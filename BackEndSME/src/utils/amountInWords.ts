const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const GROUP_UNITS = ["", " nghìn", " triệu", " tỷ"];

function readGroup(value: number, isLeading: boolean): string {
  const hundreds = Math.floor(value / 100);
  const tens = Math.floor((value % 100) / 10);
  const units = value % 10;
  const words: string[] = [];

  if (hundreds > 0 || !isLeading) words.push(DIGITS[hundreds], "trăm");
  if (tens > 1) words.push(DIGITS[tens], "mươi");
  else if (tens === 1) words.push("mười");
  else if (units > 0 && words.length > 0) words.push("lẻ");

  if (units === 1 && tens > 1) words.push("mốt");
  else if (units === 5 && tens > 0) words.push("lăm");
  else if (units > 0) words.push(DIGITS[units]);
  return words.join(" ");
}

/** Đọc số tiền VND thành chữ, ví dụ 1.250.000 → "Một triệu hai trăm năm mươi nghìn đồng". */
export function amountInWords(amount: number): string {
  let rest = Math.round(Math.abs(amount));
  if (rest === 0) return "Không đồng";

  const groups: number[] = [];
  while (rest > 0) {
    groups.push(rest % 1000);
    rest = Math.floor(rest / 1000);
  }
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    // Từ nghìn tỷ trở lên: nhóm thứ 5 là "nghìn", rồi nhóm tỷ vẫn phải đọc chữ "tỷ".
    const unit = i > 3 ? GROUP_UNITS[i - 3] : GROUP_UNITS[i];
    if (groups[i] > 0) parts.push(readGroup(groups[i], i === groups.length - 1) + unit);
    else if (i === 3 && groups.length > 4) parts.push("tỷ");
  }
  const text = `${amount < 0 ? "âm " : ""}${parts.join(" ")} đồng`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
