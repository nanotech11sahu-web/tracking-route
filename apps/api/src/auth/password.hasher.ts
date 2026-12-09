import { randomBytes, scrypt as scryptCb, timingSafeEqual, ScryptOptions } from 'crypto';

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw, salt, len, opts, (e, k) => (e ? rej(e) : res(k))));

export interface PasswordHasher {
  readonly algorithm: string;
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

export class ScryptHasher implements PasswordHasher {
  readonly algorithm = 'scrypt';
  private readonly N = 16384;
  private readonly r = 8;
  private readonly p = 1;

  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await scrypt(password, salt, 32, { N: this.N, r: this.r, p: this.p });
    return `scrypt$${this.N}$${this.r}$${this.p}$${salt.toString('hex')}$${key.toString('hex')}`;
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const parts = stored.split('$');
    if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
    const [, N, r, p, saltHex, keyHex] = parts;
    const expected = Buffer.from(keyHex, 'hex');
    const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
