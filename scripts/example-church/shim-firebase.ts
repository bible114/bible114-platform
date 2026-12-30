// 예시교회(로컬) 전용: 서버의 구글 인증 부분만 에뮬레이터용으로 바꾼다. 배포되지 않는다.
export * from "../../supabase/functions/_shared/firebase.ts";
import { PlatformError } from "../../supabase/functions/_shared/errors.ts";

const PROJECT = Deno.env.get("EXAMPLE_PROJECT") || "";
const FIRESTORE = Deno.env.get("FIRESTORE_EMULATOR_HOST") || "";
const AUTH = Deno.env.get("FIREBASE_AUTH_EMULATOR_HOST") || "";
if (
  !PROJECT.startsWith("demo-") || !FIRESTORE.startsWith("127.0.0.1:") ||
  !AUTH.startsWith("127.0.0.1:")
) throw new Error("예시교회는 이 컴퓨터의 에뮬레이터에서만 켤 수 있습니다.");

// 구글 주소로 나가는 요청을 모두 에뮬레이터로 돌리고, 나머지 바깥 요청은 막는다.
const realFetch = globalThis.fetch;

// 에뮬레이터는 주소에 붙은 transaction 값을 읽지 못하고 멈춘다.
// 같은 거래 안에서 읽는 batchGet으로 바꿔 보내고, 답은 원래 모양으로 돌려준다.
const readInTransaction = async (url: URL, init?: RequestInit) => {
  const [head, tail] = url.pathname.split("/documents/");
  const segments = tail.split("/").map(decodeURIComponent);
  if (init?.method && init.method !== "GET" || segments.length % 2 !== 0) {
    throw new Error(`예시교회가 모르는 거래 요청: ${url.pathname}`);
  }
  const name = `${head.replace("/v1/", "")}/documents/${segments.join("/")}`;
  const response = await realFetch(
    `http://${FIRESTORE}${head}/documents:batchGet`,
    {
      method: "POST",
      headers: init?.headers,
      body: JSON.stringify({
        documents: [name],
        transaction: url.searchParams.get("transaction"),
      }),
    },
  );
  if (!response.ok) return response;
  const found = (await response.json())[0]?.found;
  return found
    ? Response.json(found)
    : Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
};
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "firestore.googleapis.com") {
    return url.searchParams.has("transaction")
      ? readInTransaction(url, init)
      : realFetch(`http://${FIRESTORE}${url.pathname}${url.search}`, init);
  }
  if (url.hostname === "identitytoolkit.googleapis.com") {
    return realFetch(
      `http://${AUTH}/identitytoolkit.googleapis.com${url.pathname}${url.search}`,
      init,
    );
  }
  return Promise.reject(new Error(`예시교회에서 막은 바깥 요청: ${url.host}`));
};

export const getServiceAccessToken = () =>
  Promise.resolve({ token: "owner", projectId: PROJECT });

const decode = (part: string) =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(
        atob(part.replace(/-/g, "+").replace(/_/g, "/")),
        (c) => c.charCodeAt(0),
      ),
    ),
  );
export const verifyFirebaseIdToken = (
  idToken: string,
  options: { allowAnonymous?: boolean } = {},
) => {
  try {
    const claims = decode(idToken.split(".")[1]);
    if (
      claims.aud !== PROJECT || !claims.sub || claims.exp * 1000 < Date.now()
    ) throw new Error("bad token");
    const signInProvider = claims.firebase?.sign_in_provider ?? null;
    const anonymous = signInProvider === "anonymous";
    if (anonymous && !options.allowAnonymous) {
      throw new PlatformError("ANONYMOUS_NOT_ALLOWED");
    }
    return Promise.resolve({
      uid: claims.sub as string,
      anonymous,
      signInProvider,
      claims,
    });
  } catch (error) {
    return Promise.reject(
      error instanceof PlatformError
        ? error
        : new PlatformError("TOKEN_INVALID", { cause: error }),
    );
  }
};
const b64 = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(
    /=+$/,
    "",
  );
export const createFirebaseCustomToken = (
  uid: string,
  claims: Record<string, unknown>,
) => Promise.resolve(`${b64({ alg: "none" })}.${b64({ uid, claims })}.`);
