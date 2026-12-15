// 떠 있는 도구 창(성능 실험실). 검색창 같은 모달과 따로 열리고 닫힌다.
import { create } from 'zustand';

export const useFloat = create<{ perf: boolean }>(() => ({ perf: false }));
