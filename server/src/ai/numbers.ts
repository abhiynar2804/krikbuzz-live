const units = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const other: Record<string, number> = { hundred: 100, century: 100, dozen: 12, couple: 2, brace: 2, hattrick: 3, duck: 0, nil: 0 };

/** Every number a text states, written as digits or as words */
export function numbersIn(text: string): number[] {
  const words = text.toLowerCase().replace(/half[- ]century/g, "50").replace(/hat[- ]trick/g, "hattrick")
    .match(/\d+(?:\.\d+)?|[a-z]+/g) ?? [];
  const found: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const ten = tens.indexOf(word);
    if (/^\d/.test(word)) found.push(Number(word));
    else if (ten >= 0) {
      const unit = units.indexOf(words[i + 1] ?? "");
      const joined = unit > 0 && unit < 10;
      found.push((ten + 2) * 10 + (joined ? unit : 0));
      if (joined) i++;
    } else if (units.includes(word)) found.push(units.indexOf(word));
    else if (Object.hasOwn(other, word)) found.push(other[word]!);
  }
  return found;
}

export function onlyUses(text: string, allowed: readonly number[]): boolean {
  return numbersIn(text).every((n) => allowed.includes(n));
}
