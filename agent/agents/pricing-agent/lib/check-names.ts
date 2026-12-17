import { matchName } from "./match-name.ts";
import { readOptions } from "./read-options.ts";

export function checkNames(html: string, form?: string, origin?: string) {
  const forms = readOptions(html, "form");
  if (!form) return { ok: false, reason: "Form is missing. Ask the user.", options: forms };
  const formMatch = matchName(form, forms);
  if (!formMatch.found) {
    const reason = `This plant has no form "${form}". Do not choose another form. Ask the user.`;
    return { ok: false, reason, options: forms };
  }

  const origins = readOptions(html, "origin");
  if (!origin) return { ok: true, form: formMatch.value };
  const originMatch = matchName(origin, origins);
  if (!originMatch.found) return { ok: false, reason: `This plant has no origin "${origin}".`, options: origins };

  return { ok: true, form: formMatch.value, origin: originMatch.value };
}
