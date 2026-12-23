import type { ReactNode } from "react";

// Puts an element where a translated sentence has {slot}, since the word order differs per language.
export const Sentence = ({ text, children }: { text: string, children: ReactNode }) => {
  const [before, after] = text.split("{slot}");
  return <>{before}{children}{after}</>;
};
