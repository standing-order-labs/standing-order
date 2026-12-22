import type { Metadata } from "next";
import { getSiteConfig } from "../../../lib/config";

export const metadata: Metadata = {
  title: "Docs - Standing Order",
  description: "Documentation for Standing Order, organized by audience.",
};

interface DocLink {
  label: string;
  path: string;
  description: string;
}

interface DocSection {
  audience: string;
  summary: string;
  links: DocLink[];
}

const sections: DocSection[] = [
  {
    audience: "New users",
    summary: "Start here to understand what Standing Order does and how it works.",
    links: [
      { label: "FAQ", path: "docs/FAQ.md", description: "Common questions about the protocol." },
      { label: "Glossary", path: "docs/GLOSSARY.md", description: "Terms used across the docs." },
      { label: "Roadmap", path: "docs/ROADMAP.md", description: "What's planned next." },
    ],
  },
  {
    audience: "Developers",
    summary: "Build against the contract or run the project locally.",
    links: [
      { label: "Architecture", path: "docs/ARCHITECTURE.md", description: "How the pieces fit together." },
      { label: "Development guide", path: "docs/DEVELOPMENT.md", description: "Local setup and workflow." },
      { label: "Event schema", path: "docs/EVENT_SCHEMA.md", description: "Contract events emitted on-chain." },
      {
        label: "Allowance revocation",
        path: "docs/ALLOWANCE_REVOCATION.md",
        description: "How subscribers can revoke token allowances.",
      },
      { label: "Contributing guide", path: "docs/CONTRIBUTING_GUIDE.md", description: "How to contribute code." },
      { label: "Architecture decision records", path: "docs/adr/README.md", description: "Why things are built this way." },
    ],
  },
  {
    audience: "Auditors and reviewers",
    summary: "Security posture, review process, and verifying deployments.",
    links: [
      { label: "Threat model", path: "docs/THREAT_MODEL.md", description: "Assets, actors, and mitigations." },
      { label: "Security policy", path: "SECURITY.md", description: "How to report vulnerabilities." },
      { label: "PR security checklist", path: "docs/PR_SECURITY.md", description: "Security checks for pull requests." },
      { label: "Review guidelines", path: "docs/REVIEW_GUIDELINES.md", description: "What reviewers look for." },
      {
        label: "Verifying deployments",
        path: "docs/VERIFYING_DEPLOYMENTS.md",
        description: "How to confirm a deployed contract matches the source.",
      },
    ],
  },
  {
    audience: "Maintainers",
    summary: "Process docs for running the project.",
    links: [
      { label: "Governance", path: "GOVERNANCE.md", description: "Decision-making process." },
      { label: "Maintainers", path: "MAINTAINERS.md", description: "Who maintains this project." },
      { label: "Releasing", path: "docs/RELEASING.md", description: "How releases are cut." },
      { label: "Issue guidelines", path: "docs/ISSUE_GUIDELINES.md", description: "How issues are triaged and labeled." },
    ],
  },
];

export default function DocsPage() {
  const config = getSiteConfig();
  return (
    <main>
      <h1>Documentation</h1>
      <p>Documentation for Standing Order, grouped by who is reading it.</p>
      {sections.map((section) => (
        <section key={section.audience} aria-labelledby={`docs-${section.audience}`}>
          <h2 id={`docs-${section.audience}`}>{section.audience}</h2>
          <p>{section.summary}</p>
          <ul>
            {section.links.map((link) => (
              <li key={link.path}>
                <a href={`${config.repoUrl}/blob/main/${link.path}`} rel="noreferrer">
                  {link.label}
                </a>{" "}
                - {link.description}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
