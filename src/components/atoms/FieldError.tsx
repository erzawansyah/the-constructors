export type FieldErrorProps = {
  message?: string;
};

/** Small error text under a field; renders nothing without a message. */
export function FieldError({ message }: FieldErrorProps) {
  if (message === undefined || message === "") {
    return null;
  }
  return (
    <p data-slot="field-error" role="alert" className="text-sm text-dropped">
      {message}
    </p>
  );
}
