const steps = [
  {
    title: "A merchant publishes a plan",
    text: "The plan fixes the token, the amount and the period.",
  },
  {
    title: "A subscriber opts in once",
    text: "They approve a token allowance and subscribe. The first period is paid straight to the merchant.",
  },
  {
    title: "Anyone triggers each due payment",
    text: "A keeper calls charge when a period has elapsed. The contract moves funds from subscriber to merchant and never holds a balance.",
  },
  {
    title: "The subscriber can cancel at any time",
    text: "Cancelling stops future charges, even while the contract is paused.",
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading">
      <h2 id="how-heading">How it works</h2>
      <ol>
        {steps.map((step) => (
          <li key={step.title}>
            <strong>{step.title}.</strong> {step.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
