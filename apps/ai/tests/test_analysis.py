import json

import httpx
import pytest

from ai.analysis.judge import JEV_URL, FakeJudge, JevJudge, JudgeError, Verdict
from ai.analysis.preprocess import Turn, clean, find_questions, to_turns
from ai.analysis.privacy import mask
from ai.analysis.rubric import ITEMS, TOTAL_WEIGHT
from ai.analysis.specificity import ItemResult, score_specificity, total_score
from ai.analysis.summarizer import SummaryError, parse_summary
from ai.schemas import TranscriptLine

ME, MENTOR = 3, 9


def line(speaker, text, start):
    role = "MENTEE" if speaker == ME else "MENTOR"
    return TranscriptLine(speaker_id=speaker, role=role, text=text, start_ms=start, end_ms=start + 1000)


def turns_with(*mentee_texts):
    out = []
    for i, t in enumerate(mentee_texts):
        out += [Turn(ME, "MENTEE", t), Turn(MENTOR, "MENTOR", f"멘토 답변 {i}")]
    return out


# ── 루브릭 ──

def test_rubric_has_5_items_of_4_checks_and_weights_sum_100():
    assert len(ITEMS) == 5
    assert all(len(item.checks) == 4 for item in ITEMS)
    assert TOTAL_WEIGHT == 100
    keys = [c.key for item in ITEMS for c in item.checks]
    assert len(set(keys)) == 20


# ── 전처리 ──

def test_clean_removes_fillers_but_keeps_words():
    assert clean("어 그 음 Spring 으로 했어요") == "Spring 으로 했어요"
    assert clean("어떻게 그래서") == "어떻게 그래서"  # 단어 안의 '어', '그' 는 그대로


def test_to_turns_sorts_merges_same_speaker_and_drops_short():
    lines = [line(ME, "두 번째 문장이에요", 2000), line(ME, "첫 문장이에요", 0), line(MENTOR, "네", 3000), line(ME, "세 번째예요", 4000)]
    turns = to_turns(lines)
    assert turns == [Turn(ME, "MENTEE", "첫 문장이에요 두 번째 문장이에요 세 번째예요")]


def test_find_questions_by_mark_or_ending():
    turns = [Turn(ME, "MENTEE", "DB에 둘까요 Redis에 둘까요? 저는 잘 모르겠어요. 면접은 언제 보나요"), Turn(MENTOR, "MENTOR", "어떤가요?")]
    assert find_questions(turns, ME) == ["DB에 둘까요 Redis에 둘까요?", "면접은 언제 보나요"]


# ── PrivacyGuard ──

def test_mask_personal_info():
    text = "제 번호는 010-1234-5678 이고 메일은 me@test.com, 주민번호 990101-1234567"
    assert mask(text) == "제 번호는 [연락처] 이고 메일은 [이메일], 주민번호 [주민번호]"


def test_mask_keeps_ordinary_numbers():
    assert mask("프로젝트 2개를 6개월 동안 했어요") == "프로젝트 2개를 6개월 동안 했어요"


# ── 점수 계산 ──

def test_total_score_matches_design_example():
    # 설계 06 예시: ①3 ②2 ③1 ④2.5 ⑤2 → 54.4점
    items = [ItemResult(k, w, lv) for (k, w), lv in zip([("s", 25), ("g", 20), ("a", 20), ("q", 25), ("f", 10)], [3, 2, 1, 2.5, 2])]
    assert total_score(items) == 54.4


def test_total_score_excludes_na_from_denominator():
    items = [ItemResult("s", 25, 4), ItemResult("q", 25, None)]
    assert total_score(items) == 100.0


async def test_specificity_levels_from_probabilities():
    judge = FakeJudge(default=0.0, overrides={"1a": 0.9, "1b": 0.8, "1c": 0.2, "2a": 0.51})
    result = await score_specificity(turns_with("컴공 4학년이에요", "백엔드 가고 싶어요", "포트폴리오 봐 주세요"), ME, judge)
    levels = {i.key: i.level for i in result.items}
    assert result.scorable
    assert levels["situation"] == 2 and levels["goal"] == 1
    assert levels["question"] is None  # 질문 0개 → N/A
    # (2/4·25 + 1/4·20) ÷ 75 × 100
    assert result.score == round((12.5 + 5) / 75 * 100, 1)


async def test_question_item_averages_per_question():
    probs = iter([{"4a": 0.9, "4b": 0.9, "4c": 0.9, "4d": 0.9}, {"4a": 0.0, "4b": 0.0, "4c": 0.0, "4d": 0.0}])

    class PerQuestionJudge(FakeJudge):
        async def judge(self, state, checks, rules):
            if "4a" in checks:
                return Verdict(next(probs), self.model)
            return Verdict({k: 0.0 for k in checks}, self.model)

    result = await score_specificity(turns_with("DB에 둘까요 Redis에 둘까요?", "면접은 어때요?", "알겠습니다"), ME, PerQuestionJudge())
    question = next(i for i in result.items if i.key == "question")
    assert question.level == 2.0  # (4 + 0) / 2


async def test_too_few_mentee_turns_is_unscorable_without_calls():
    judge = FakeJudge(default=1.0)
    result = await score_specificity(turns_with("안녕하세요", "네 알겠어요"), ME, judge)
    assert not result.scorable and result.score == 0.0
    assert judge.calls == []


async def test_follow_up_item_sees_mentor_lines_others_do_not():
    judge = FakeJudge()
    await score_specificity(turns_with("상황 설명이에요", "목표 설명이에요", "다음 행동이에요"), ME, judge)
    for state, checks in judge.calls:
        assert ("MENTOR:" in state) == ("5a" in checks)


async def test_uncertain_counts_probabilities_near_half():
    judge = FakeJudge(default=0.0, overrides={"1a": 0.45, "2b": 0.6})
    result = await score_specificity(turns_with("가", "나다라", "마바사"), ME, judge)
    assert result.uncertain == 2


# ── Jev 판정기 ──

def jev(handler):
    return JevJudge(httpx.AsyncClient(transport=httpx.MockTransport(handler)), "k", "jev-1.14.0", retry_delays=(0, 0))


async def test_jev_sends_noul_questions_and_reads_probabilities():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"model": "jev-1.14.0", "answers": {
            "1a": {"type": "noul", "noul": 0.8}, "1b": {"type": "noul", "noul": 0.1}}, "usage": {}})

    verdict = await jev(handler).judge("MENTEE: 안녕", {"1a": "states position", "1b": "names project"}, "RULES")
    assert verdict.probs == {"1a": 0.8, "1b": 0.1} and verdict.model == "jev-1.14.0"
    assert seen["url"] == JEV_URL and seen["auth"] == "Bearer k"
    assert seen["body"]["model"] == "jev-1.14.0"
    assert seen["body"]["questions"]["1a"]["type"] == "noul"
    assert "RULES" in seen["body"]["questions"]["1a"]["instructions"]


async def test_jev_retries_on_429_then_succeeds():
    responses = iter([httpx.Response(429), httpx.Response(200, json={"model": "jev-1.14.0", "answers": {"x": {"noul": 1.0}}})])
    assert (await jev(lambda r: next(responses)).judge("s", {"x": "q"}, "")).probs == {"x": 1.0}


async def test_jev_raises_on_client_error_without_retry():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(422, json={"detail": "bad"})

    with pytest.raises(JudgeError):
        await jev(handler).judge("s", {"x": "q"}, "")
    assert len(calls) == 1


async def test_jev_raises_after_retries_exhausted():
    with pytest.raises(JudgeError):
        await jev(lambda r: httpx.Response(529)).judge("s", {"x": "q"}, "")


# ── 요약 출력 파싱 ──

def test_parse_summary_from_code_block():
    raw = (
        '설명입니다\n```json\n{"summary": "요약", "keyPoints": ["a","b","c","d","e","f"], '
        '"shortTermChecklist": ["x","y","z"], "longTermChecklist": ["l1","l2"]}\n```'
    )
    s = parse_summary(raw)
    assert s.summary == "요약" and s.key_points == ["a", "b", "c", "d", "e"]
    assert s.short_term == ["x", "y", "z"] and s.long_term == ["l1", "l2"]


def test_parse_summary_old_checklist_format_becomes_short_term():
    s = parse_summary('{"summary": "요약", "keyPoints": ["a","b","c"], "checklist": ["x","y","z"]}')
    assert s.short_term == ["x", "y", "z"] and s.long_term == []


@pytest.mark.parametrize("raw", ["JSON 없음", '{"summary": "", "keyPoints": [], "shortTermChecklist": []}', '{"summary": "a", "keyPoints": ["1"], "shortTermChecklist": ["x","y","z"]}', '{"summary": "a", "keyPoints": ["1","2","3"], "shortTermChecklist": ["x"]}', "{broken"])
def test_parse_summary_rejects_bad_output(raw):
    with pytest.raises(SummaryError):
        parse_summary(raw)


async def test_jev_reports_the_model_that_actually_answered():
    ok = httpx.Response(200, json={"model": "jev-1.15.0", "answers": {"x": {"noul": 1.0}}})
    assert (await jev(lambda r: ok).judge("s", {"x": "q"}, "")).model == "jev-1.15.0"


async def test_specificity_records_answered_model_not_requested():
    class NewerJudge(FakeJudge):
        model = "jev-1.14.0"

        async def judge(self, state, checks, rules):
            return Verdict({k: 0.9 for k in checks}, "jev-1.15.0")

    result = await score_specificity(turns_with("가나다", "라마바", "사아자"), ME, NewerJudge())
    assert result.judge_model == "jev-1.15.0"
