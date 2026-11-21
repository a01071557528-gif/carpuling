"""발화 구체도의 측정 오차(SEM)와 최소 탐지 변화량(MDC) 재기

같은 내용을 표현만 바꾼 대화(eval/mdc_dialogs.jsonl: 원본 + 바꾼 버전 2개)를
실제 서버와 같은 파이프라인(마스킹 → 턴 정리 → 구체도)으로 여러 번 채점한다.
내용이 같으니 점수도 같아야 한다 → 점수가 흔들린 만큼이 측정 오차다.

  대화마다 SD (버전 × 반복 점수 전체)
  SEM   = √(평균 SD²)        (대화들의 분산을 합친 값)
  MDC95 = 1.96 × √2 × SEM    (두 번 잰 점수의 차이가 우연히 이보다 클 확률 5%)

실행 (apps/ai 에서, JEV_API_KEY 필요 · 가상 대화라 외부 전송 문제 없음):
  uv run python eval/measure_mdc.py [반복 횟수=3] [결과 CSV 경로]

루브릭(RUBRIC_VERSION)이나 판정 모델(JEV_MODEL)이 바뀌면 다시 재야 한다.
"""

import asyncio
import csv
import json
import math
import random
import statistics as st
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import httpx

from ai.analysis.judge import JevJudge
from ai.analysis.preprocess import to_turns
from ai.analysis.privacy import mask
from ai.analysis.rubric import RUBRIC_VERSION
from ai.analysis.specificity import YES, score_specificity
from ai.config import settings
from ai.schemas import TranscriptLine

DATA = Path(__file__).with_name("mdc_dialogs.jsonl")
MENTEE, MENTOR = 3, 9
Z95 = 1.96
PARALLEL_SESSIONS = 4


def to_lines(turns: list[list[str]]) -> list[TranscriptLine]:
    out = []
    for i, (who, text) in enumerate(turns):
        sid = MENTEE if who == "멘티" else MENTOR
        out.append(TranscriptLine(speaker_id=sid, role="MENTEE" if sid == MENTEE else "MENTOR",
                                  text=mask(text), start_ms=i * 5000, end_ms=i * 5000 + 4000))
    return out


def pooled_sem(sds: list[float]) -> float:
    return math.sqrt(sum(s * s for s in sds) / len(sds))


def mdc(sem: float) -> float:
    return Z95 * math.sqrt(2) * sem


def bootstrap_mdc(sds: list[float], n: int = 5000, seed: int = 0) -> tuple[float, float]:
    """대화 단위로 다시 뽑아 MDC 의 95% 범위를 구한다 (대화가 10개뿐이라 값이 불확실)."""
    rng = random.Random(seed)
    vals = sorted(mdc(pooled_sem([rng.choice(sds) for _ in sds])) for _ in range(n))
    return vals[int(0.025 * n)], vals[int(0.975 * n)]


async def main(reps: int, csv_path: str | None) -> None:
    rows = [json.loads(l) for l in DATA.read_text(encoding="utf-8").splitlines() if l.strip()]
    gate = asyncio.Semaphore(PARALLEL_SESSIONS)
    results = []  # (id, group, version, rep, score, {check: prob}, judge_model)

    async with httpx.AsyncClient(timeout=60) as http:
        judge = JevJudge(http, settings.jev_api_key, settings.jev_model)

        async def run(row, rep):
            async with gate:
                r = await score_specificity(to_turns(to_lines(row["turns"])), MENTEE, judge)
            checks = {k: v for item in r.items for k, v in item.checks.items()}
            results.append((row["id"], row["group"], row["version"], rep, r.score, checks, r.judge_model))

        await asyncio.gather(*(run(row, rep) for row in rows for rep in range(reps)))

    by_dialog = defaultdict(list)
    for res in results:
        by_dialog[res[0]].append(res)

    print(f"루브릭 {RUBRIC_VERSION} · 판정 모델 {sorted({r[6] for r in results})} · {date.today()}")
    print(f"대화 {len(by_dialog)}개 × 버전 {len({r[2] for r in results})}개 × 반복 {reps}회 = {len(results)}번 채점\n")
    print("대화  그룹   평균    SD   반복SD  표현SD   점수")

    sds, rep_sds, ver_sds, groups = [], [], [], defaultdict(list)
    flips = defaultdict(int)
    for did in sorted(by_dialog):
        rs = by_dialog[did]
        scores = [r[4] for r in rs]
        sd = st.pstdev(scores)
        by_ver = defaultdict(list)
        for r in rs:
            by_ver[r[2]].append(r[4])
        rep_sd = math.sqrt(st.mean(st.pvariance(v) for v in by_ver.values()))  # 같은 버전 반복의 흔들림
        ver_sd = st.pstdev([st.mean(v) for v in by_ver.values()])  # 버전(표현) 사이의 흔들림
        sds.append(sd); rep_sds.append(rep_sd); ver_sds.append(ver_sd); groups[rs[0][1]].append(sd)
        for key in rs[0][5]:
            passed = {r[5][key] >= YES for r in rs if key in r[5]}
            if len(passed) > 1:
                flips[key] += 1
        print(f"{did}  {rs[0][1]:<4} {st.mean(scores):6.1f} {sd:5.1f} {rep_sd:7.1f} {ver_sd:7.1f}   "
              + " ".join(f"{s:.0f}" for s in sorted(scores)))

    sem = pooled_sem(sds)
    lo, hi = bootstrap_mdc(sds)
    print(f"\nSEM = {sem:.2f}점 → MDC95 = {mdc(sem):.1f}점 (부트스트랩 95% 범위 {lo:.1f}~{hi:.1f})")
    print(f"  반복만의 SEM {pooled_sem(rep_sds):.2f} · 표현 차이만의 SEM {pooled_sem(ver_sds):.2f}")
    for g, v in groups.items():
        print(f"  {g} 그룹 SEM {pooled_sem(v):.2f} → MDC {mdc(pooled_sem(v)):.1f}")
    no_ceiling = [sd for did, sd in zip(sorted(by_dialog), sds) if st.mean(r[4] for r in by_dialog[did]) < 99]
    if len(no_ceiling) < len(sds):
        print(f"  100점 근처 대화 제외 시 SEM {pooled_sem(no_ceiling):.2f} → MDC {mdc(pooled_sem(no_ceiling)):.1f}")
    print("\n버전 · 반복에 따라 통과/불통과가 바뀐 체크 (대화 수): "
          + ", ".join(f"{k} {n}" for k, n in sorted(flips.items(), key=lambda x: -x[1])))

    if csv_path:
        with open(csv_path, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            keys = sorted({k for r in results for k in r[5]})
            w.writerow(["id", "group", "version", "rep", "score", "judge_model", *keys])
            for r in sorted(results):
                w.writerow([*r[:5], r[6], *(round(r[5].get(k, float("nan")), 3) for k in keys)])
        print(f"\n원시 점수 저장: {csv_path}")


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 3, sys.argv[2] if len(sys.argv) > 2 else None))
