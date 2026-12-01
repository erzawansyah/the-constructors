import { Fragment, type ReactNode } from "react";
import { splitTemplate } from "./template-segments";

export type TemplateTextProps = {
  /** Name used in the error message (usually the copy key). */
  templateName: string;
  /** The raw template text, placeholders unfilled. */
  template: string;
  /** One node per placeholder name; metric numbers arrive as MonoNumber nodes. */
  values: Readonly<Record<string, ReactNode>>;
};

/**
 * Renders a raw copy template with each `{name}` replaced by the node in
 * `values`. Throws naming the placeholder when a value is missing.
 */
export function TemplateText({ templateName, template, values }: TemplateTextProps) {
  const segments = splitTemplate(templateName, template, Object.keys(values));
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "text" ? (
          <Fragment key={index}>{segment.text}</Fragment>
        ) : (
          <Fragment key={index}>{values[segment.name]}</Fragment>
        ),
      )}
    </>
  );
}
