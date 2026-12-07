// Pages 함수: 트렌드 탭 항목 옆의 '☆ 저장 / ★ 저장됨' 버튼을 받아 KV("trend_saved")에 적는다.
// 저장할 때 그 줄의 글을 같이 담아 둬서, 다이제스트가 대시보드에서 밀려난 뒤에도 남는다.
// PC 수집이 data/private/trend_saved.json으로 내려받고, 일요일 주간 정리가 "저장해 둔 것"으로 참고한다.
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
import { TREND_ITEM_RE, listItems } from "../../src/render.js";

const MAX_SAVED = 300;

const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

const reply = (text, status) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) return reply("다른 사이트에서 온 요청이라 막았어요. 트렌드 탭을 새로 열고 다시 눌러 주세요.", 403);
  const form = await request.formData();
  const act = String(form.get("act") || "");
  const id = String(form.get("id") || "");
  const back = String(form.get("back") || "");
  const m = TREND_ITEM_RE.exec(id);
  if (!m || (act !== "add" && act !== "del")) return reply("잘못된 요청이에요.", 400);

  const trend = JSON.parse((await env.HUB.get("trend")) || "null");
  const store = JSON.parse((await env.HUB.get("trend_saved")) || '{"items":[]}');
  store.items = store.items.filter((s) => s.id !== id);
  if (act === "add") {
    // 글은 보낸 값이 아니라 서버가 가진 다이제스트에서 찾는다(지난 7일 전문, 없으면 꼬리표 모음).
    const digest = (trend?.digests || []).find((d) => d.date === m[1]);
    const text = (digest && listItems(digest.text)[Number(m[2])]) ||
      Object.values(trend?.tags || {}).flat().find((r) => r.id === id)?.text;
    if (!text) return reply("지금 목록에 없는 항목이에요. 트렌드 탭을 새로 열어 보세요.", 404);
    store.items.unshift({ id, date: m[1], text, at: new Date().toISOString() });
    store.items = store.items.slice(0, MAX_SAVED);
  }
  await env.HUB.put("trend_saved", JSON.stringify(store));

  const tag = back.startsWith("tag:") && Object.hasOwn(trend?.tags || {}, back.slice(4)) ? back.slice(4) : "";
  const location = back === "saved" ? "/trend#saved" : tag ? `/trend?tag=${encodeURIComponent(tag)}#i${id}` : `/trend#i${id}`;
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}
