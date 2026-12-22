import type { Messages } from "../lib/i18n";

export function HowItWorks({ messages }: { messages: Messages["howItWorks"] }) {
  return (
    <section aria-labelledby="how-heading">
      <h2 id="how-heading">{messages.heading}</h2>
      <ol>
        {messages.steps.map((step) => (
          <li key={step.title}>
            <strong>{step.title}.</strong> {step.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
