import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { NotificationStatus, NotificationType, ServerEvents } from '@carpuling/shared';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { Notification } from './entities/notification.entity';

const MESSAGES: Record<NotificationType, { title: string; body: string }> = {
  CHECKLIST_D14: {
    title: '영수증 이행 체크 시간이에요 🧾',
    body: '2주 전 멘토링에서 받은 체크리스트, 얼마나 해냈는지 체크해 주세요.',
  },
  SURVEY_REMIND: {
    title: '하차 설문이 남아 있어요',
    body: '설문을 제출하면 멘토링 요약과 체크리스트(영수증)를 받을 수 있어요.',
  },
};

/** 알림 발송 (FR-13) — 현재는 소켓(접속 중일 때) + 로그. FCM · 이메일은 TODO */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    private readonly realtime: RealtimeService,
  ) {}

  async send(n: Notification) {
    const msg = MESSAGES[n.type];
    try {
      this.realtime.toUser(n.userId, ServerEvents.NOTIFICATION, {
        notificationId: n.id,
        type: n.type,
        refId: n.refId,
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

  /** 알림함 — 발송된 알림만 최신순 */
  listMine(userId: number) {
    return this.notifications.find({
      where: { userId, scheduledAt: LessThanOrEqual(new Date()), status: NotificationStatus.SENT },
      order: { scheduledAt: 'DESC' },
      take: 50,
    });
  }
}
