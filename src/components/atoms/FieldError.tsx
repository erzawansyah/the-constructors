export type FieldErrorProps = {
  message?: string;
  /** Lets a field point at this message with aria-describedby. */
  id?: string;
};

/** Small error text under a field; renders nothing without a message. */
export function FieldError({ message, id }: FieldErrorProps) {
  if (message === undefined || message === "") {
    return null;
  }
  return (
    <p id={id} data-slot="field-error" role="alert" className="text-sm text-dropped">
      {message}
    </p>
  );
}
