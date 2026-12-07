// 학교·학과 공지 게시판(로그인 불필요)의 첫 페이지를 가져온다. Python school_notices.py와 같은 결과를 낸다.
import { charLen, charSlice, fetchText, summarizeHtml, unescapeHtml } from "./util.js";

const BASE = "https://www.joongbu.ac.kr";
export const BOARDS = {
  "학사공지": "/board.es?mid=a10301000000&bid=0007",
  "장학공지": "/board.es?mid=a10302000000&bid=0008",
  "비교과공지": "/board.es?mid=a10303000000&bid=0009",
  "정보보호학전공": "/board.es?mid=f50501000000&bid=0180",
};
const LINK_RE = /<a href="([^"]*act=view[^"]*list_no=(\d+)[^"]*)"\s+onclick="goView[^"]*"\s+title="([^"]*)"/g;
const WRITER_RE = /aria-title="(?:작성부서|작성자)">([^<]*)</;
const DATE_RE = />\s*(20\d\d)\/(\d\d)\/(\d\d)\s*</;
const BODY_RE = /<div class="tb_contents">([\s\S]*?)<\/div>\s*<\/div>\s*<p class="BtnArea"/;

export function parse(page, board) {
  const matches = [...page.matchAll(LINK_RE)];
  return matches.map((m, i) => {
    const end = m.index + m[0].length;
    // 제목 링크 뒤, 다음 글 링크 전까지가 한 줄(작성부서·등록일)이다.
    const row = page.slice(end, i + 1 < matches.length ? matches[i + 1].index : end + 3000);
    const writer = row.match(WRITER_RE);
    const posted = row.match(DATE_RE);
    const path = unescapeHtml(m[1]).replace(/&(tag|nPage)=[^&]*/g, "");
    return {
      id: `${board}:${m[2]}`,
      board,
      title: unescapeHtml(m[3]).trim(),
      writer: writer ? writer[1].trim() : "",
      date: posted ? `${posted[1]}-${posted[2]}-${posted[3]}` : "",
      url: BASE + path,
    };
  });
}

// 공지 본문 앞부분 요약. 가져오지 못하면 빈 문자열.
export async function fetchSummary(notice, limit = 200) {
  let page;
  try {
    ({ text: page } = await fetchText(notice.url));
  } catch {
    return "";
  }
  const m = page.match(BODY_RE);
  let text = summarizeHtml(m ? m[1] : "", limit + charLen(notice.title));
  if (text.startsWith(notice.title)) text = text.slice(notice.title.length).trimStart(); // 본문 첫 줄에 제목을 다시 쓰는 글이 많다.
  // 본문 없이 첨부파일만 있는 글: "파일.pdf (240KB / 다운로드:39회 / 미리보기:22회) 다운로드 미리보기"
  text = text.replace(/\s*\([\d.]+\s*[KMG]?B \/ 다운로드:\d+회 \/ 미리보기:\d+회\)\s*다운로드\s*미리보기/g, "");
  return charSlice(text, limit).trimEnd() + (charLen(text) > limit ? "…" : "");
}

// 게시판 하나가 죽어도 나머지는 가져온다. 실패한 게시판 이름도 같이 돌려준다.
export async function collect() {
  const notices = [];
  const failed = [];
  for (const [board, path] of Object.entries(BOARDS)) {
    try {
      const { text } = await fetchText(BASE + path);
      notices.push(...parse(text, board));
    } catch (e) {
      console.log(`[경고] ${board} 게시판을 못 가져옴: ${e.message}`);
      failed.push(board);
    }
  }
  return { notices, failed };
}
