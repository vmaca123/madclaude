// Pages 함수: '학교' 탭(/school). 과목 카드·주간 시간표·학교 메시지·공지·학사일정을 KV에서 그린다(src/hubpage.js).
import { hubPage } from "../../src/hubpage.js";

export const onRequestGet = ({ env, request }) => hubPage(env, request, "school");
