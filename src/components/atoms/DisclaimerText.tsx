export type DisclaimerTextProps = {
  text: string;
};

/** Renders a disclaimer string passed by the caller (Requirements 3.7, 9.22, 10.6). */
export function DisclaimerText({ text }: DisclaimerTextProps) {
  return (
    <p data-slot="disclaimer-text" className="text-sm text-muted-foreground">
      {text}
    </p>
  );
}
