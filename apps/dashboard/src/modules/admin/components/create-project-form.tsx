"use client";

import { notify } from "@remcostoeten/notifier";
import type { CreatedProject, Visibility } from "@spoar/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { projectsKey } from "@/modules/analytics/use-projects";

import { apiEndpoint } from "@/shared/api/endpoint";
import { Button } from "@/shared/ui/button";
import { Code } from "@/shared/ui/code";
import { CopyButton } from "@/shared/ui/copy-button";
import { ChoiceCards } from "@/shared/ui/choice-cards";
import { Field } from "@/shared/ui/field";
import { TagInput } from "@/shared/ui/tag-input";
import { createProject } from "../actions";
import { envBlock } from "../env-block";
import {
  defaultOrigins,
  fieldErrors,
  isOrigin,
  originOf,
  suggestId,
  visibilityChoices,
} from "../form";
import type { FieldErrors } from "../form";
import { KeyReveal } from "./key-reveal";
import { failureMessage } from "@/shared/api/failure";

type Draft = {
  domain: string;
  id: string;
  name: string;
  visibility: Visibility;
  allowedOrigins: string[];
  idTouched: boolean;
  originsTouched: boolean;
};

const empty: Draft = {
  domain: "",
  id: "",
  name: "",
  visibility: "public",
  allowedOrigins: [],
  idTouched: false,
  originsTouched: false,
};

function Created({ project }: { project: CreatedProject }) {
  const env = envBlock({
    project: project.data.id,
    endpoint: apiEndpoint(),
    publicKey: project.data.publicKey,
    secretKey: project.data.secretKey,
  });
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        <b>{project.data.name}</b> is ready. The secret key below is shown once; rotate it from the
        project page if it is lost.
      </p>
      <KeyReveal
        title="Secret key"
        value={project.data.secretKey}
        note="For server-side ingest, sent as Authorization: Bearer. Stored as a hash."
      />
      <section className="card grid gap-3 p-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="caps">Environment</h2>
          <CopyButton value={env} />
        </div>
        <Code value={env} />
      </section>
    </div>
  );
}

export function CreateProjectForm() {
  const [draft, setDraft] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreatedProject | null>(null);

  if (created) return <Created project={created} />;

  function setDomain(domain: string) {
    setDraft((current) => ({
      ...current,
      domain,
      id: current.idTouched ? current.id : suggestId(domain),
      allowedOrigins: current.originsTouched ? current.allowedOrigins : defaultOrigins(domain),
    }));
  }

  return (
    <form
      className="grid max-w-xl gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setErrors({});
        const result = await createProject({
          id: draft.id,
          name: draft.name.trim() || draft.domain.trim(),
          domain: draft.domain.trim(),
          visibility: draft.visibility,
          allowedOrigins: draft.allowedOrigins,
        });
        setBusy(false);
        if (!result.ok) {
          setErrors(fieldErrors(result.error));
          notify.error(failureMessage(result.error, "create the project"));
          return;
        }
        notify.success(`Created ${result.value.data.id}`);
        void queryClient.invalidateQueries({ queryKey: projectsKey });
        setCreated(result.value);
      }}
    >
      <Field
        label="Domain"
        htmlFor="domain"
        error={errors.domain}
        hint="The site's host. The id and origins fill in from it."
      >
        <input
          id="domain"
          className="control"
          autoComplete="off"
          spellCheck={false}
          placeholder="example.com"
          required
          value={draft.domain}
          aria-invalid={errors.domain ? "true" : undefined}
          onChange={(event) => setDomain(event.target.value)}
        />
      </Field>
      <Field
        label="Project id"
        htmlFor="id"
        error={errors.id}
        hint="Lowercase letters, digits, dots and dashes. Used in every URL and cannot change."
      >
        <input
          id="id"
          className="control font-mono"
          autoComplete="off"
          spellCheck={false}
          pattern="[a-z0-9][a-z0-9.-]*"
          maxLength={64}
          required
          value={draft.id}
          aria-invalid={errors.id ? "true" : undefined}
          onChange={(event) => setDraft({ ...draft, id: event.target.value, idTouched: true })}
        />
      </Field>
      <Field label="Name" htmlFor="name" error={errors.name} hint="Defaults to the domain.">
        <input
          id="name"
          className="control"
          autoComplete="off"
          maxLength={128}
          value={draft.name}
          aria-invalid={errors.name ? "true" : undefined}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </Field>
      <ChoiceCards
        name="visibility"
        label="Visibility"
        value={draft.visibility}
        choices={visibilityChoices}
        onChange={(visibility) => setDraft({ ...draft, visibility })}
      />
      {errors.visibility ? <p className="text-err text-xs">{errors.visibility}</p> : null}
      <Field
        label="Allowed origins"
        htmlFor="allowedOrigins"
        error={errors.allowedOrigins}
        hint="Filled in from the domain. Press Enter after each origin; none accepts every origin."
      >
        <TagInput
          id="allowedOrigins"
          values={draft.allowedOrigins}
          placeholder="https://example.com"
          normalize={originOf}
          isValid={isOrigin}
          invalid={Boolean(errors.allowedOrigins)}
          onChange={(allowedOrigins) =>
            setDraft({ ...draft, allowedOrigins, originsTouched: true })
          }
        />
      </Field>
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Creating" : "Create project"}
        </Button>
      </div>
    </form>
  );
}
