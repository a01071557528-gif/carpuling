import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import { NotificationStatus, NotificationType, ServerEvents } from '@carpuling/shared';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Notification } from './entities/notification.entity';

const MESSAGES: Record<NotificationType, { title: string; body: string }> = {
  CHECKLIST_DAILY: {
    title: '오늘의 실행 체크리스트 ✅',
    body: '멘토링에서 받은 체크리스트, 해낸 항목을 체크해 주세요. 단기 항목은 1주일 안에 끝내 보세요!',
  },
  CHECKLIST_D14: {
    title: '영수증 이행 체크 시간이에요 🧾',
    body: '멘토링에서 받은 체크리스트, 얼마나 해냈는지 체크해 주세요.',
  },
  SURVEY_REMIND: {
    title: '하차 설문이 남아 있어요',
    body: '설문을 제출하면 멘토링 요약(영수증)과 실행 체크리스트를 받을 수 있어요.',
  },
};

const isChecklist = (t: NotificationType) => t === NotificationType.CHECKLIST_DAILY || t === NotificationType.CHECKLIST_D14;

/** 알림 발송 (FR-13) — 현재는 소켓(접속 중일 때) + 로그 + 알림함(GET /notifications). FCM · 이메일은 TODO */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(Receipt) private readonly receipts: Repository<Receipt>,
    private readonly realtime: RealtimeService,
  ) {}

  async send(n: Notification) {
    const msg = MESSAGES[n.type];
    try {
      const [view] = await this.withLinks([n]);
      this.realtime.toUser(n.userId, ServerEvents.NOTIFICATION, {
        notificationId: n.id,
        type: n.type,
        refId: n.refId,
        link: view?.link ?? null,
        ...msg,
      });
      // TODO: FCM 푸시 (firebase-admin) · 이메일 (nodemailer) 발송
      this.logger.log(`[알림] user ${n.userId} ← ${n.type} (ref ${n.refId})`);
      await this.notifications.update({ id: n.id }, { status: NotificationStatus.SENT, sentAt: new Date() });
    } catch (err) {
      await this.notifications.update({ id: n.id }, { status: NotificationStatus.FAILED });
      throw err; // BullMQ 재시도
    }
  }

  /** 알림함 — 발송된 알림만 최신순. 누르면 갈 화면(link)과 문구를 같이 돌려줌 */
  async listMine(userId: number) {
    const rows = await this.notifications.find({
      where: { userId, scheduledAt: LessThanOrEqual(new Date()), status: NotificationStatus.SENT },
      order: { scheduledAt: 'DESC' },
      take: 50,
    });
    return this.withLinks(rows);
  }

  /**
   * 알림을 눌렀을 때 갈 화면
   *  - 실행 체크리스트 → /participants/{탑승 ID}/checklist   (refId = 영수증 ID 라서 탑승 ID 로 바꿈)
   *  - 설문 리마인드   → /participants/{탑승 ID}/survey      (refId = 탑승 ID)
   */
  private async withLinks(rows: Notification[]) {
    const receiptIds = rows.filter((n) => isChecklist(n.type) && n.refId).map((n) => n.refId!);
    const receipts = receiptIds.length
      ? await this.receipts.find({ where: { id: In(receiptIds) }, select: { id: true, participantId: true } })
      : [];
    const participantOf = new Map(receipts.map((r) => [r.id, r.participantId]));

    return rows.map((n) => {
      let link: string | null = null;
      if (isChecklist(n.type) && n.refId && participantOf.has(n.refId)) {
        link = `/participants/${participantOf.get(n.refId)}/checklist`;
      } else if (n.type === NotificationType.SURVEY_REMIND && n.refId) {
        link = `/participants/${n.refId}/survey`;
      }
      return { ...n, ...MESSAGES[n.type], link };
    });
  }
}
