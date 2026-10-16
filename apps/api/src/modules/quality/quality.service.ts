import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { QualityReportStatus, ReceiptStatus } from '@carpuling/shared';
import {
  ChecklistSubmittedEvent,
  DomainEvent,
  SpecificityScoredEvent,
  SurveySubmittedEvent,
} from '../../common/events';
import { EngagementLog } from '../engagement/entities/engagement-log.entity';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { MentorProfile } from '../users/entities/mentor-profile.entity';
import { QualityReport } from './entities/quality-report.entity';
import { growthToScore, round2, surveyToScore, totalScore } from './quality.formula';

/**
 * 운행리포트(멘토 품질지수) — FR-12, FR-14, 설계서 1-10
 *
 * 신호가 들어오는 시점마다 세션 리포트를 갱신하고, 멘토 누적값을 다시 계산합니다.
 *   하차 직후 설문 → calcSession()      : 설문 · 몰입도
 *   D+14 이행 체크 → applyChecklist()   : 이행률 (전원 제출 시 FINAL)
 *   다음 멘토링    → applyGrowth()      : 구체도 성장 → "이전" 멘토의 리포트에 반영
 * 모든 이력이 quality_reports 에 남아 산정 근거를 추적할 수 있습니다 (NFR-08).
 */
@Injectable()
export class QualityService {
  private readonly logger = new Logger(QualityService.name);

  constructor(
    @InjectRepository(QualityReport) private readonly reports: Repository<QualityReport>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    @InjectRepository(EngagementLog) private readonly engagementLogs: Repository<EngagementLog>,
    @InjectRepository(Receipt) private readonly receipts: Repository<Receipt>,
    @InjectRepository(MentorProfile) private readonly mentorProfiles: Repository<MentorProfile>,
  ) {}

  @OnEvent(DomainEvent.SurveySubmitted)
  async onSurvey(e: SurveySubmittedEvent) {
    await this.calcSession(e.sessionId);
  }

  @OnEvent(DomainEvent.ChecklistSubmitted)
  async onChecklist(e: ChecklistSubmittedEvent) {
    await this.applyChecklist(e.sessionId);
  }

  @OnEvent(DomainEvent.SpecificityScored)
  async onSpecificity(e: SpecificityScoredEvent) {
    await this.applyGrowth(e.participantId);
  }

  /** 세션 품질지수: 설문 평균 + 몰입도 평균 (1:N 은 멘티 전체 평균) */
  async calcSession(sessionId: number) {
    const session = await this.sessions.findOneByOrFail({ id: sessionId });
    const participantIds = await this.participantIdsOf(sessionId);

    const survey = await this.surveys
      .createQueryBuilder('s')
      .select('AVG((s.q_satisfaction + s.q_goal + s.q_clarity + s.q_recommend) / 4.0)', 'avg')
      .where('s.participant_id IN (:...ids)', { ids: participantIds })
      .getRawOne<{ avg: number | null }>();

    const engagement = await this.engagementLogs
      .createQueryBuilder('e')
      .select('AVG(e.score)', 'avg')
      .where('e.participant_id IN (:...ids)', { ids: participantIds })
      .getRawOne<{ avg: number | null }>();

    const report =
      (await this.reports.findOne({ where: { sessionId } })) ??
      this.reports.create({ sessionId, mentorId: session.mentorId, checklistScore: null, growthScore: null });

    report.surveyScore = survey?.avg != null ? surveyToScore(Number(survey.avg)) : 0;
    // 몰입도 데이터가 없으면(카메라 OFF 등) 0 으로 저장 — 정책 확정 시 수정
    report.engagementScore = engagement?.avg != null ? round2(Number(engagement.avg)) : 0;
    await this.saveWithTotal(report);
  }

  /** D+14 이행률: 제출된(CLOSED) 영수증들의 평균 완료율. 전원 제출 시 FINAL */
  async applyChecklist(sessionId: number) {
    const report = await this.reports.findOne({ where: { sessionId } });
    if (!report) return this.logger.warn(`session ${sessionId}: 리포트 없이 이행 체크가 들어옴`);

    const participantIds = await this.participantIdsOf(sessionId);
    const receipts = await this.receipts.find({
      where: { participantId: In(participantIds) },
      relations: { items: true },
    });
    const closed = receipts.filter((r) => r.status === ReceiptStatus.CLOSED);
    if (closed.length === 0) return;

    const rates = closed.map((r) => r.items.filter((i) => i.isDone).length / Math.max(r.items.length, 1));
    report.checklistScore = round2((rates.reduce((a, b) => a + b, 0) / rates.length) * 100);
    // TODO(정책 미정): 끝까지 제출하지 않는 멘티가 있을 때 언제 FINAL 로 볼지 (설계서 1-9 ※)
    if (closed.length === receipts.length) report.status = QualityReportStatus.FINAL;
    await this.saveWithTotal(report);
  }

  /**
   * 1-10 성장 판단: 이 탑승(현재)의 구체도를 같은 멘티의 직전 탑승과 비교해
   * 직전 탑승의 멘토 리포트에 growth_score 를 반영합니다.
   */
  async applyGrowth(participantId: number) {
    const current = await this.participants.findOneByOrFail({ id: participantId });
    if (current.specificityScore == null) return;

    const previous = await this.participants.findOne({
      where: {
        menteeId: current.menteeId,
        id: Not(current.id),
        joinedAt: LessThan(current.joinedAt),
        specificityScore: Not(IsNull()),
      },
      order: { joinedAt: 'DESC' },
    });
    if (!previous || previous.specificityScore == null) return; // 첫 탑승이면 비교 대상 없음

    const prevReport = await this.reports.findOne({ where: { sessionId: previous.sessionId } });
    if (!prevReport) return; // 직전 세션에 설문이 없어 리포트가 없는 경우

    const score = growthToScore(current.specificityScore - previous.specificityScore);
    // 1:N 에서 여러 멘티가 각각 다음 탑승을 하면 평균으로 누적 (임시)
    prevReport.growthScore = prevReport.growthScore == null ? score : round2((prevReport.growthScore + score) / 2);
    await this.saveWithTotal(prevReport);
    this.logger.log(
      `성장 반영: mentee ${current.menteeId} 구체도 ${previous.specificityScore} → ${current.specificityScore}, ` +
        `mentor ${prevReport.mentorId} growth=${prevReport.growthScore}`,
    );
  }

  /** 멘토 누적 품질지수 = 세션 리포트 total_score 평균 (임시) */
  async recalcMentor(mentorId: number) {
    const row = await this.reports
      .createQueryBuilder('r')
      .select('AVG(r.total_score)', 'avg')
      .where('r.mentor_id = :mentorId', { mentorId })
      .getRawOne<{ avg: number | null }>();
    await this.mentorProfiles.update({ mentorId }, { cumulativeQi: round2(Number(row?.avg ?? 0)) });
  }

  /** S-09 운행리포트 대시보드 */
  async dashboard(mentorId: number) {
    const profile = await this.mentorProfiles.findOneBy({ mentorId });
    const reports = await this.reports
      .createQueryBuilder('r')
      .innerJoin(Session, 's', 's.session_id = r.session_id')
      .select([
        'r.session_id AS "sessionId"',
        's.title AS "title"',
        's.ended_at AS "endedAt"',
        'r.survey_score AS "surveyScore"',
        'r.engagement_score AS "engagementScore"',
        'r.checklist_score AS "checklistScore"',
        'r.growth_score AS "growthScore"',
        'r.total_score AS "totalScore"',
        'r.status AS "status"',
      ])
      .where('r.mentor_id = :mentorId', { mentorId })
      .orderBy('s.ended_at', 'ASC')
      .getRawMany();

    const avg = (key: string) => {
      const vals = reports.map((r) => r[key]).filter((v) => v != null).map(Number);
      return vals.length ? round2(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    };
    const last = reports.at(-1);
    const prev = reports.at(-2);

    // 멘티 한마디 — 익명 (멘티 정보 없이 내용만)
    const comments = await this.surveys
      .createQueryBuilder('sv')
      .innerJoin(SessionParticipant, 'p', 'p.participant_id = sv.participant_id')
      .innerJoin(Session, 's', 's.session_id = p.session_id')
      .select(['sv.comment AS "comment"', 'sv.submitted_at AS "submittedAt"'])
      .where('s.mentor_id = :mentorId', { mentorId })
      .andWhere('sv.comment IS NOT NULL')
      .orderBy('sv.submitted_at', 'DESC')
      .limit(20)
      .getRawMany();

    return {
      cumulativeQi: profile?.cumulativeQi ?? 0,
      change: last && prev ? round2(Number(last.totalScore) - Number(prev.totalScore)) : null,
      breakdown: {
        engagement: avg('engagementScore'),
        survey: avg('surveyScore'),
        checklist: avg('checklistScore'),
        growth: avg('growthScore'),
      },
      trend: reports,
      comments,
      // TODO: AI 운행 피드백 (FeedbackAnalyzer) — 저장 테이블이 설계서에 없어 추가 논의 필요
    };
  }

  private async saveWithTotal(report: QualityReport) {
    report.totalScore = totalScore({
      engagement: report.engagementScore,
      survey: report.surveyScore,
      checklist: report.checklistScore,
      growth: report.growthScore,
    });
    await this.reports.save(report);
    await this.recalcMentor(report.mentorId);
  }

  private async participantIdsOf(sessionId: number) {
    const rows = await this.participants.find({ where: { sessionId }, select: { id: true } });
    return rows.length ? rows.map((r) => r.id) : [-1]; // 빈 IN () 방지
  }
}
