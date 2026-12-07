// Pages 함수: '오늘' 탭(/). 지금 할 1개·오늘 띠·이번 주 마감·할 일을 KV에서 그린다(src/hubpage.js).
import { hubPage } from "../../src/hubpage.js";

export const onRequestGet = ({ env, request }) => hubPage(env, request, "today");
