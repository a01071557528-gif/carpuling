import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const IV_LEN = 12; // GCM 권장 IV 길이
const TAG_LEN = 16;

/**
 * 대화록 암호화 (NFR-02, 설계서 1-7 "AES-256-GCM 암호화 저장")
 * 저장 형식: [IV 12B][AuthTag 16B][암호문] 을 하나의 BYTEA 로 저장
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = Buffer.from(config.getOrThrow<string>('TRANSCRIPT_ENC_KEY'), 'base64');
    if (this.key.length !== 32) {
      throw new Error('TRANSCRIPT_ENC_KEY 는 32바이트(base64 인코딩)여야 합니다.');
    }
  }

  encrypt(plain: string): Buffer {
    const iv = randomBytes(IV_LEN);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  }

  decrypt(blob: Buffer): string {
    const iv = blob.subarray(0, IV_LEN);
    const tag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const data = blob.subarray(IV_LEN + TAG_LEN);
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  }
}
