import type { ReactNode } from "react";
import type { StatusCheck } from "@open8/types";
import { Field, FieldLabel } from "@open8/ui";

import { CopyInput } from "../../components/copy-input";

interface Provider {
  /** Where the values come from. */
  create: ReactNode;
  addressStep: string;
  addressName: string;
}

const providers: Partial<Record<StatusCheck["key"], Provider>> = {
  sign_in: {
    create: (
      <>
        Create an OAuth 2.0 app on the{" "}
        <Outside href="https://create.roblox.com/dashboard/credentials">Roblox Creator Dashboard</Outside>,
        with the <Code>openid</Code> and <Code>profile</Code> scopes.
      </>
    ),
    addressStep: "Give the app this redirect URL:",
    addressName: "Redirect URL"
  },
  discord: {
    create: (
      <>
        Create an application in the{" "}
        <Outside href="https://discord.com/developers/applications">Discord developer portal</Outside>. On
        its Bot page, turn on Server Members Intent.
      </>
    ),
    addressStep: "On its OAuth2 page, add both of these redirect URLs:",
    addressName: "Redirect URL"
  },
  radio: {
    create: (
      <>
        Create a project on <Outside href="https://cloud.livekit.io">LiveKit Cloud</Outside>.
      </>
    ),
    addressStep: "In the project's settings, add this webhook URL:",
    addressName: "Webhook URL"
  }
};

/** The steps from nothing to connected, for a service that still needs settings on the server. */
export function SetupGuide({ check }: { check: StatusCheck }) {
  const provider = providers[check.key];
  return (
    <ol className="max-w-prose list-decimal space-y-3 pl-5 text-sm marker:text-muted-foreground">
      {provider ? (
        <>
          <li>{provider.create}</li>
          <li>
            {provider.addressStep}
            <div className="mt-2 space-y-2">
              {check.addresses.map((address) => (
                <Field key={address}>
                  <FieldLabel className="sr-only">{provider.addressName}</FieldLabel>
                  <CopyInput value={address} name={provider.addressName} />
                </Field>
              ))}
            </div>
          </li>
        </>
      ) : null}
      <li>
        Fill in <Settings names={check.missing} /> in the <Code>.env</Code> file on your server.
      </li>
      <li>
        <Restart />
      </li>
    </ol>
  );
}

/** "A, B and C", for names in the `.env` file. */
export function Settings({ names }: { names: string[] }) {
  return names.map((name, index) => (
    <span key={name}>
      {index === 0 ? "" : index === names.length - 1 ? " and " : ", "}
      <Code>{name}</Code>
    </span>
  ));
}

/** Settings are only read when the server starts. */
export function Restart() {
  return (
    <>
      Restart it with <Code>docker compose up -d</Code>. On Railway, change the service's variables and
      redeploy instead.
    </>
  );
}

function Outside({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </a>
  );
}

function Code({ children }: { children: string }) {
  return <code className="break-words">{children}</code>;
}
