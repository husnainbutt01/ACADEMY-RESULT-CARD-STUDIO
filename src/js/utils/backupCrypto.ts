import type {
  SchoolClass,
  SchoolConfig,
  StudentRecord,
  TeacherInvite,
} from '../types/school';

export interface AcademyBackupPayload {
  format: 'nl-academy-backup';
  version: 1;
  exportedAt: string;
  principalId: string;
  sourceDatabaseId: string;
  academyName: string;
  schoolConfig: Omit<SchoolConfig, 'updatedAt'>;
  classes: Array<Omit<SchoolClass, 'createdAt' | 'updatedAt'>>;
  studentsByClass: Record<string, Array<Omit<StudentRecord, 'createdAt' | 'updatedAt'>>>;
  teacherInvites: Array<Omit<TeacherInvite, 'createdAt' | 'updatedAt'>>;
}

export interface EncryptedBackupEnvelope {
  format: 'nl-academy-encrypted-backup';
  version: 1;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: string;
  academyName: string;
}

const BACKUP_KDF_ITERATIONS = 150000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptAcademyBackup(
  payload: AcademyBackupPayload,
  passphrase: string
): Promise<EncryptedBackupEnvelope> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 6) {
    throw new Error('Backup passphrase kam az kam 6 characters ka hona chahiye.');
  }

  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(cleanPass, salt, BACKUP_KDF_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    format: 'nl-academy-encrypted-backup',
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: BACKUP_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    exportedAt: payload.exportedAt,
    academyName: payload.academyName,
  };
}

function validateBackupPayload(raw: unknown): AcademyBackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file ka format valid nahi hai.');
  }
  const obj = raw as Partial<AcademyBackupPayload>;
  if (obj.format !== 'nl-academy-backup' || obj.version !== 1) {
    throw new Error('Ye supported academy backup file nahi hai.');
  }
  if (!obj.schoolConfig || typeof obj.schoolConfig !== 'object') {
    throw new Error('Backup mein schoolConfig missing hai.');
  }
  if (!Array.isArray(obj.classes)) {
    throw new Error('Backup mein classes array missing hai.');
  }
  if (!obj.studentsByClass || typeof obj.studentsByClass !== 'object') {
    throw new Error('Backup mein studentsByClass map missing hai.');
  }
  return {
    format: 'nl-academy-backup',
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    principalId: typeof obj.principalId === 'string' ? obj.principalId : '',
    sourceDatabaseId: typeof obj.sourceDatabaseId === 'string' ? obj.sourceDatabaseId : '',
    academyName: typeof obj.academyName === 'string' ? obj.academyName : obj.schoolConfig.schoolName || 'Academy',
    schoolConfig: obj.schoolConfig,
    classes: obj.classes,
    studentsByClass: obj.studentsByClass,
    teacherInvites: Array.isArray(obj.teacherInvites) ? obj.teacherInvites : [],
  };
}

export async function decryptAcademyBackup(
  rawJson: string,
  passphrase: string
): Promise<AcademyBackupPayload> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Valid encrypted backup file select karein.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file khali ya corrupt hai.');
  }

  const envelope = parsed as Partial<EncryptedBackupEnvelope>;
  if (
    envelope.format !== 'nl-academy-encrypted-backup' ||
    envelope.cipher !== 'AES-256-GCM' ||
    typeof envelope.salt !== 'string' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('Sirf AES-256 encrypted academy backup (.json) files restore ki ja sakti hain.');
  }

  const cleanPass = passphrase.trim();
  if (cleanPass.length < 6) {
    throw new Error('Backup decrypt karne ke liye sahi passphrase darj karein (min 6 chars).');
  }

  const iterations = Math.min(500000, Math.max(10000, Number(envelope.iterations) || BACKUP_KDF_ITERATIONS));
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  const key = await deriveAesKey(cleanPass, salt, iterations, ['decrypt']);
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Ghalat passphrase ya tampered backup file! Decrypt nahi ho saka.');
  }

  const text = new TextDecoder().decode(plainBuf);
  return validateBackupPayload(JSON.parse(text));
}

export interface AllAcademiesBackupPayload {
  format: 'nl-all-academies-backup';
  version: 1;
  exportedAt: string;
  academyCount: number;
  academies: AcademyBackupPayload[];
}

export interface EncryptedAllAcademiesEnvelope {
  format: 'nl-all-academies-encrypted-backup';
  version: 1;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: string;
  academyCount: number;
}

export async function encryptAllAcademiesBackup(
  payload: AllAcademiesBackupPayload,
  passphrase: string
): Promise<EncryptedAllAcademiesEnvelope> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 6) {
    throw new Error('Backup passphrase kam az kam 6 characters ka hona chahiye.');
  }

  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(cleanPass, salt, BACKUP_KDF_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    format: 'nl-all-academies-encrypted-backup',
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: BACKUP_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    exportedAt: payload.exportedAt,
    academyCount: payload.academyCount,
  };
}

export async function decryptAllAcademiesBackup(
  rawJson: string,
  passphrase: string
): Promise<AllAcademiesBackupPayload> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Valid encrypted backup file select karein.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file khali ya corrupt hai.');
  }

  const envelope = parsed as Partial<EncryptedAllAcademiesEnvelope>;
  if (
    envelope.format !== 'nl-all-academies-encrypted-backup' ||
    envelope.cipher !== 'AES-256-GCM' ||
    typeof envelope.salt !== 'string' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('Sirf AES-256 encrypted All-Academies backup (.json) file select karein.');
  }

  const cleanPass = passphrase.trim();
  if (cleanPass.length < 6) {
    throw new Error('Backup decrypt karne ke liye sahi passphrase darj karein (min 6 chars).');
  }

  const iterations = Math.min(500000, Math.max(10000, Number(envelope.iterations) || BACKUP_KDF_ITERATIONS));
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  const key = await deriveAesKey(cleanPass, salt, iterations, ['decrypt']);
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Ghalat passphrase ya tampered backup file! Decrypt nahi ho saka.');
  }

  const decoded = JSON.parse(new TextDecoder().decode(plainBuf)) as Partial<AllAcademiesBackupPayload>;
  if (decoded.format !== 'nl-all-academies-backup' || !Array.isArray(decoded.academies)) {
    throw new Error('Backup file ke andar academies list valid nahi hai.');
  }

  const validAcademies = decoded.academies.map((a) => validateBackupPayload(a));
  return {
    format: 'nl-all-academies-backup',
    version: 1,
    exportedAt: typeof decoded.exportedAt === 'string' ? decoded.exportedAt : new Date().toISOString(),
    academyCount: validAcademies.length,
    academies: validAcademies,
  };
}

export function triggerJsonDownload(data: unknown, filename: string): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

