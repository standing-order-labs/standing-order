export function StatusBanner({ text }: { text: string }) {
  return (
    <div role="note" className="banner">
      <strong>{text}</strong>
    </div>
  );
}
