import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { App } from './App';
import { closeCode, openCode, openDoc, select, setLens, useApp } from './state/store';
import { nav } from './canvas/nav';
import { autoAnswer, instruct, scenarioAuto } from './agent/actions';
import { startScenarioA } from './agent/scenarioA';
import { autoB, startScenarioB } from './scenario/guideB';
import { useStudy } from './scenario/study';
import { useFloat } from './panels/float';

// 자동 점검(스모크 테스트)용 손잡이
Object.assign(window, { atlas: { useApp, nav, openCode, closeCode, openDoc, select, setLens, instruct, autoAnswer, scenarioAuto, startScenarioA, startScenarioB, autoB, useStudy, useFloat } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
