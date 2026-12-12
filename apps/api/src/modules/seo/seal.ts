import { noop } from "@spoar/shared/noop";
import type { Nullable } from "@spoar/shared/semantic";

export type Sealer = {
  seal: (text: string, purpose: string) => Promise<string>;
  open: (sealed: string, purpose: string) => Promise<Nullable<string>>;
};

const ivBytes = 12;

/**
 * @name createSealer
 * @description Encrypts short texts with AES-256-GCM under a key derived from one of the API's
 * secrets. A text only opens with the same secret and the purpose it was sealed for, so a sealed
 * sign-in state never passes as a stored token. `open` answers null for anything else.
 *
 * @example
 * const { seal, open } = createSealer(process.env.BETTER_AUTH_SECRET ?? "");
 * await open(await seal("1//refresh", "token"), "token"); // "1//refresh"
 */
export function createSealer(secret: string): Sealer {
  const encoder = new TextEncoder();
  let derived: Nullable<Promise<CryptoKey>> = null;

  async function derive() {
    const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
      "deriveKey",
    ]);
    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new Uint8Array(),
        info: encoder.encode("spoar:google-connection"),
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  function key() {
    derived ??= derive();
    return derived;
  }

  return {
    seal: async (text, purpose) => {
      const iv = crypto.getRandomValues(new Uint8Array(ivBytes));
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encoder.encode(purpose) },
        await key(),
        encoder.encode(text),
      );
      return Buffer.concat([iv, new Uint8Array(encrypted)]).toString("base64url");
    },
    open: async (sealed, purpose) => {
      try {
        const bytes = new Uint8Array(Buffer.from(sealed, "base64url"));
        const opened = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: bytes.slice(0, ivBytes),
            additionalData: encoder.encode(purpose),
          },
          await key(),
          bytes.slice(ivBytes),
        );
        return new TextDecoder().decode(opened);
      } catch {
        noop();
        return null;
      }
    },
  };
}
