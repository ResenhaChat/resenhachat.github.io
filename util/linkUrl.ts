const URL_IN_TEXT_PATTERN = /https?:\/\/[^\s<>"']+/i;
const TRAILING_PUNCTUATION_PATTERN = /[.,;:!?)\]}]+$/;

/** Primeira URL http(s) do texto, sem pontuação final; undefined quando não há. Espelha LinkUrl.firstIn do servidor. */
export function firstUrl(text: string | null | undefined): string | undefined {
    const match = URL_IN_TEXT_PATTERN.exec(text ?? "");

    return match?.[0].replace(TRAILING_PUNCTUATION_PATTERN, "") || undefined;
}
