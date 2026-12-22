export function StatusBanner({ text }: { text: string }) {
  return (
    <header>
      <div role="note" className="banner">
        <strong>{text}</strong>
      </div>
    </header>
  );
}
