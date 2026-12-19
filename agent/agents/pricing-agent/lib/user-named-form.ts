const FORM_WORDS = [
  "dry", "dried", "raw", "fresh", "unprocessed", "wet", "moist", "frozen", "powder", "powdered",
  "יבש", "יבשה", "יבשים", "יבשות",
  "טרי", "טריה", "טרייה", "טריים", "טריות",
  "גולמי", "גולמית", "גולמיים", "גולמיות",
  "רטוב", "רטובה", "רטובים", "רטובות",
  "קפוא", "קפואה", "קפואים", "קפואות",
  "אבקה",
];
// Hebrew words may carry a one-letter prefix, e.g. "והיבשה".
const FORM_PATTERN = new RegExp(`(?<!\\p{L})[והבלמש]?(${FORM_WORDS.join("|")})(?!\\p{L})`, "iu");

interface Message {
  role: string;
  content: unknown;
}

export function userTexts(messages: readonly Message[]): string[] {
  return messages
    .filter((message) => message.role === "user")
    .flatMap((message) => {
      if (typeof message.content === "string") return [message.content];
      if (!Array.isArray(message.content)) return [];
      return message.content
        .filter((part) => part?.type === "text" && typeof part.text === "string")
        .map((part) => part.text as string);
    });
}

export function userNamedForm(texts: string[]): boolean {
  return texts.some((text) => FORM_PATTERN.test(text));
}
