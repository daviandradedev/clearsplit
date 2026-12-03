export type PixKeyKind = "cpf" | "cnpj" | "email" | "phone" | "evp";

export type ValidatedPixKey = {
  kind: PixKeyKind;
  normalized: string;
  masked: string;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const PHONE_E164_REGEX = /^\+55\d{10,11}$/;

function isValidCpfDigits(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i);
  }
  const firstCheck = (sum * 10) % 11 === 10 ? 0 : (sum * 10) % 11;
  if (firstCheck !== Number(digits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * (11 - i);
  }
  const secondCheck = (sum * 10) % 11 === 10 ? 0 : (sum * 10) % 11;
  return secondCheck === Number(digits[10]);
}

function isValidCnpjDigits(digits: string): boolean {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(digits[i]) * weights1[i]!;
  const rem1 = sum % 11;
  const check1 = rem1 < 2 ? 0 : 11 - rem1;
  if (check1 !== Number(digits[12])) return false;
  sum = 0;
  for (let i = 0; i < 13; i += 1) sum += Number(digits[i]) * weights2[i]!;
  const rem2 = sum % 11;
  const check2 = rem2 < 2 ? 0 : 11 - rem2;
  return check2 === Number(digits[13]);
}

function hasUnsafeCharacters(value: string): boolean {
  return /[\u0000-\u001f\u007f<>`"'\\]/.test(value) || /^https?:/i.test(value);
}

export function validatePixKey(raw: string): ValidatedPixKey | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 77 || hasUnsafeCharacters(trimmed)) return null;

  if (UUID_REGEX.test(trimmed)) {
    const normalized = trimmed.toLowerCase();
    return {
      kind: "evp",
      normalized,
      masked: `${normalized.slice(0, 8)}-••••-${normalized.slice(-4)}`,
    };
  }

  if (EMAIL_REGEX.test(trimmed)) {
    const normalized = trimmed.toLowerCase();
    const [local = "", domain = ""] = normalized.split("@");
    const maskedLocal =
      local.length <= 2 ? `${local[0] ?? "*"}*` : `${local.slice(0, 2)}•••${local.slice(-1)}`;
    return {
      kind: "email",
      normalized,
      masked: `${maskedLocal}@${domain}`,
    };
  }

  if (trimmed.startsWith("+")) {
    const compact = trimmed.replace(/[\s()-]/g, "");
    if (PHONE_E164_REGEX.test(compact)) {
      return {
        kind: "phone",
        normalized: compact,
        masked: `${compact.slice(0, 5)}•••••${compact.slice(-4)}`,
      };
    }
    return null;
  }

  const digits = trimmed.replace(/[.\-/]/g, "");
  if (digits.length === 11 && isValidCpfDigits(digits)) {
    return {
      kind: "cpf",
      normalized: digits,
      masked: `•••.${digits.slice(3, 6)}.${digits.slice(6, 9)}-••`,
    };
  }
  if (digits.length === 14 && isValidCnpjDigits(digits)) {
    return {
      kind: "cnpj",
      normalized: digits,
      masked: `${digits.slice(0, 2)}.•••.•••/${digits.slice(8, 12)}-••`,
    };
  }

  return null;
}

function formatTlv(id: string, value: string): string {
  const length = String(value.length).padStart(2, "0");
  return `${id}${length}${value}`;
}

export function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function sanitizeAscii(input: string, maxLen: number): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .\-]/g, "")
    .trim()
    .slice(0, maxLen) || "CLEARSPLIT";
}

export function isDemoPixKey(pixKey: string): boolean {
  return pixKey.trim().toLowerCase().endsWith("@clearsplit.sim");
}

type PixBrCodeParams = {
  pixKey: string;
  receiverName: string;
  amountCents: number;
  txid: string;
};

function assemblePixBrCode(params: PixBrCodeParams, simulated: boolean): string {
  const validated = validatePixKey(params.pixKey);
  if (!validated) {
    throw new Error("Invalid Pix key for BR Code generation");
  }
  const amountStr = (params.amountCents / 100).toFixed(2);
  const merchantAccount =
    formatTlv("00", simulated ? "br.gov.bcb.pix.sim" : "br.gov.bcb.pix") +
    formatTlv("01", validated.normalized) +
    (simulated ? formatTlv("02", "SIMULATION ONLY") : "");
  const fallbackTxid = simulated ? "CLEARSPLITSIM" : "CLEARSPLIT";
  const cleanTxid = params.txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || fallbackTxid;
  const payloadWithoutCrc =
    formatTlv("00", "01") +
    formatTlv("26", merchantAccount) +
    formatTlv("52", "0000") +
    formatTlv("53", "986") +
    formatTlv("54", amountStr) +
    formatTlv("58", "BR") +
    formatTlv("59", sanitizeAscii(params.receiverName, 25)) +
    formatTlv("60", simulated ? "SIMULACAO" : "BRASIL") +
    formatTlv("62", formatTlv("05", cleanTxid)) +
    "6304";
  return `${payloadWithoutCrc}${crc16Ccitt(payloadWithoutCrc)}`;
}

export function buildSimulatedPixBrCode(params: PixBrCodeParams): string {
  return assemblePixBrCode(params, true);
}

export function buildPixBrCode(params: PixBrCodeParams): string {
  return assemblePixBrCode(params, isDemoPixKey(params.pixKey));
}
