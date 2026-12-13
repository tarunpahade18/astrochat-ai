export function splitForSpeech(text: string, maxLength = 66): string[] {
  const spokenText = text.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').trim();
  const sentences = spokenText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
  const parts: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    for (const word of sentence.trim().split(/\s+/)) {
      if (!word) continue;
      if (current && current.length + word.length + 1 > maxLength) {
        parts.push(current);
        current = '';
      }
      current = current ? current + ' ' + word : word;
    }
    if (current && current.length >= 50) {
      parts.push(current);
      current = '';
    }
  }
  if (current) parts.push(current);
  return parts;
}
