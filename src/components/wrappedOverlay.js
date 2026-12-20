import { fetchMemberWrappedData, formatDurationParts } from '../services/wrappedService.js'

const STYLES_ID = 'wy-wrapped-2026-styles'

function ensureWrappedStyles() {
  const existing = document.getElementById(STYLES_ID)
  if (existing) existing.remove()

  const style = document.createElement('style')
  style.id = STYLES_ID
  style.textContent = `
    #wyWrappedOverlay {
      --wy-navy: #283365;
      --wy-white: #ffffff;
      --wy-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
      --wy-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
      position: fixed;
      inset: 0;
      z-index: 99999;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(15, 23, 42, 0.56);
      backdrop-filter: blur(5px);
      -webkit-backdrop-filter: blur(5px);
      font-family: 'Montserrat', system-ui, -apple-system, sans-serif;
      -webkit-tap-highlight-color: transparent;
      user-select: none;
      isolation: isolate;
    }
    #wyWrappedOverlay.is-open { display: flex; }

    #wyWrappedOverlay,
    #wyWrappedOverlay * {
      box-sizing: border-box;
    }

    #wyWrappedOverlay .wy-modal {
      position: relative;
      width: min(410px, 100%);
      height: min(680px, calc(100dvh - 32px));
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 12px 14px;
      border-radius: 28px;
      background: rgba(24, 32, 68, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      transition: background-color 0.35s var(--wy-ease-out), border-color 0.35s ease;
    }
    #wyWrappedOverlay[data-theme="light"] .wy-modal {
      background: rgba(244, 246, 251, 0.98);
      border-color: rgba(40, 51, 101, 0.16);
    }

    /* Thanh tiến trình nét liền */
    #wyWrappedOverlay .wy-top-bar {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 2px;
      flex-shrink: 0;
    }

    #wyWrappedOverlay .wy-step-list {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }

    #wyWrappedOverlay .wy-step-seg {
      flex: 1;
      min-width: 0;
      height: 14px;
      appearance: none;
      -webkit-appearance: none;
      border: 0;
      background: transparent;
      padding: 0;
      margin: 0;
      cursor: pointer;
      display: flex;
      align-items: center;
    }

    #wyWrappedOverlay .wy-step-seg-line {
      width: 100%;
      height: 3px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.28);
      transition: background-color 0.25s ease, transform 0.2s ease;
    }
    #wyWrappedOverlay[data-theme="light"] .wy-step-seg-line {
      background: rgba(40, 51, 101, 0.2);
    }
    #wyWrappedOverlay .wy-step-seg.is-done .wy-step-seg-line {
      background: rgba(255, 255, 255, 0.72);
    }
    #wyWrappedOverlay[data-theme="light"] .wy-step-seg.is-done .wy-step-seg-line {
      background: rgba(40, 51, 101, 0.55);
    }
    #wyWrappedOverlay .wy-step-seg.is-active .wy-step-seg-line {
      background: #ffffff;
      transform: scaleY(1.2);
    }
    #wyWrappedOverlay[data-theme="light"] .wy-step-seg.is-active .wy-step-seg-line {
      background: #283365;
      transform: scaleY(1.2);
    }

    #wyWrappedOverlay .wy-close-btn {
      appearance: none;
      -webkit-appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.32);
      border-radius: 999px;
      padding: 5px 10px;
      margin: 0;
      font-family: inherit;
      font-size: 10px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      flex-shrink: 0;
    }
    #wyWrappedOverlay[data-theme="light"] .wy-close-btn {
      background: #ffffff;
      color: #283365;
      border-color: rgba(40, 51, 101, 0.24);
    }

    #wyWrappedOverlay .wy-stack-stage {
      position: relative;
      width: 100%;
      flex: 1;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      perspective: 1100px;
    }
    #wyWrappedOverlay .wy-deck {
      position: relative;
      width: 100%;
      height: 100%;
      touch-action: pan-y;
      cursor: grab;
    }
    #wyWrappedOverlay .wy-deck.is-dragging { cursor: grabbing; }

    #wyWrappedOverlay .wy-card {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      border-radius: 22px;
      padding: 22px 18px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      will-change: transform, opacity;
      transition: transform 0.5s var(--wy-ease-out), opacity 0.4s ease, box-shadow 0.4s ease;
    }
    #wyWrappedOverlay .wy-deck.is-dragging .wy-card.is-top { transition: none; }
    #wyWrappedOverlay .wy-card--dark {
      background: var(--wy-navy);
      color: var(--wy-white);
      border: 1.5px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 12px 28px rgba(10, 16, 40, 0.34);
    }
    #wyWrappedOverlay .wy-card--light {
      background: var(--wy-white);
      color: var(--wy-navy);
      border: 1.5px solid rgba(40, 51, 101, 0.12);
      box-shadow: 0 12px 28px rgba(40, 51, 101, 0.12);
    }
    #wyWrappedOverlay .wy-card-inner { width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; }

    /* Thẻ 1 (slide 0): wy-intro */
    #wyWrappedOverlay .wy-intro {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-align: center;
    }
    #wyWrappedOverlay .wy-s0-anim {
      margin: 0;
      opacity: 0;
      transform: translateY(14px);
      transition: opacity 0.7s var(--wy-ease-out), transform 0.7s var(--wy-ease-out);
    }
    #wyWrappedOverlay .wy-s0-anim.is-in {
      opacity: 1;
      transform: translateY(0);
    }
    #wyWrappedOverlay .wy-s0-wrapped {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.36em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.9);
      padding-left: 0.36em;
    }
    #wyWrappedOverlay .wy-s0-brand {
      font-size: 31px;
      font-weight: 800;
      line-height: 1.15;
      letter-spacing: 0.02em;
      color: #ffffff;
    }
    #wyWrappedOverlay .wy-s0-sub {
      margin-top: 2px;
      font-size: 14px;
      font-weight: 400;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.92);
    }

    /* Thẻ 2 (slide 1): Dấu mốc gia nhập & Vote đầu tiên */
    #wyWrappedOverlay .wy-s2-stage {
      position: relative;
      width: 100%;
      min-height: 360px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    #wyWrappedOverlay .wy-solo-view {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      opacity: 0;
      transition: opacity 0.5s ease;
    }
    #wyWrappedOverlay .wy-solo-view.is-active {
      opacity: 1;
    }
    #wyWrappedOverlay .wy-clock {
      font-size: 48px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: 0.03em;
      color: #283365;
      font-variant-numeric: tabular-nums;
      transform: translateY(42px);
      transition: transform 0.85s var(--wy-ease-out);
    }
    #wyWrappedOverlay .wy-clock.is-lifted {
      transform: translateY(0);
    }
    #wyWrappedOverlay .wy-date {
      margin-top: 6px;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: rgba(40, 51, 101, 0.65);
      opacity: 0;
      transform: translateY(10px);
      transition: opacity 0.6s ease, transform 0.6s ease;
    }
    #wyWrappedOverlay .wy-date.is-shown {
      opacity: 1;
      transform: translateY(0);
    }
    #wyWrappedOverlay .wy-explain {
      margin: 12px 0 0;
      max-width: 310px;
      font-size: 13.5px;
      font-weight: 500;
      line-height: 1.6;
      color: #283365;
      opacity: 0;
      transform: translateY(12px);
      transition: opacity 0.65s ease, transform 0.65s ease;
    }
    #wyWrappedOverlay .wy-explain.is-shown {
      opacity: 1;
      transform: translateY(0);
    }
    #wyWrappedOverlay .wy-final-view {
      position: relative;
      width: 100%;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 14px;
    }
    #wyWrappedOverlay .wy-final-view.is-visible {
      display: flex;
    }
    #wyWrappedOverlay .wy-final-top {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      opacity: 0;
      transform: translateY(-8px);
      transition: opacity 0.7s var(--wy-ease-out), transform 0.7s var(--wy-ease-out);
    }
    #wyWrappedOverlay .wy-final-top.is-in {
      opacity: 1;
      transform: translateY(0);
    }
    #wyWrappedOverlay .wy-final-line {
      width: 0;
      height: 1px;
      background: rgba(40, 51, 101, 0.22);
      transition: width 0.65s var(--wy-ease-out);
    }
    #wyWrappedOverlay .wy-final-line.is-in {
      width: 56px;
    }
    #wyWrappedOverlay .wy-final-bottom {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      opacity: 1;
      transform: translateY(-92px) scale(1.15);
      transform-origin: center top;
      transition: transform 0.9s var(--wy-ease-out);
      will-change: transform;
    }
    #wyWrappedOverlay .wy-final-bottom.is-settled {
      transform: translateY(0) scale(0.86);
    }
    #wyWrappedOverlay .wy-final-time {
      font-size: 40px;
      font-weight: 800;
      line-height: 1.1;
      letter-spacing: 0.03em;
      color: #283365;
      font-variant-numeric: tabular-nums;
    }
    #wyWrappedOverlay .wy-final-date {
      margin-top: 4px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: rgba(40, 51, 101, 0.65);
    }
    #wyWrappedOverlay .wy-final-desc {
      margin: 8px 0 0;
      max-width: 315px;
      font-size: 13px;
      font-weight: 500;
      line-height: 1.55;
      color: #283365;
    }

    /* Thẻ 3 (slide 2): Nhìn lại hành trình qua chuỗi ngày */
    #wyWrappedOverlay .wy-s2-wrap { position: relative; width: 100%; min-height: 290px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    #wyWrappedOverlay .wy-s2-intro { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 0 10px; font-size: 17px; font-weight: 700; line-height: 1.55; color: #283365; opacity: 0; transform: translateY(10px); pointer-events: none; transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s2-intro.is-shown { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s2-intro.is-out { opacity: 0; transform: translateY(-10px); }
    #wyWrappedOverlay .wy-s2-body { width: 100%; display: flex; flex-direction: column; align-items: center; opacity: 0; transition: opacity 0.65s ease; }
    #wyWrappedOverlay .wy-s2-body.is-active { opacity: 1; }
    #wyWrappedOverlay .wy-s2-chart-sec { width: 100%; transition: opacity 0.7s ease, filter 0.7s ease, transform 0.7s ease; }
    #wyWrappedOverlay .wy-s2-chart-sec.is-dimmed { opacity: 0.18; filter: blur(2px); transform: scale(0.97); }
    #wyWrappedOverlay .wy-s2-col-chart { height: 158px; display: flex; align-items: flex-end; gap: 5px; padding: 10px 4px 6px; border-bottom: 1.5px solid rgba(40, 51, 101, 0.28); margin-bottom: 10px; }
    #wyWrappedOverlay .wy-s2-col-item { flex: 1; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; opacity: 0; transform: translateY(10px); transition: opacity 0.35s ease, transform 0.35s ease; }
    #wyWrappedOverlay .wy-s2-col-item.is-shown { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s2-col-val { font-size: 8.5px; font-weight: 700; margin-bottom: 4px; color: rgba(40, 51, 101, 0.72); font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s2-col-bar { width: 100%; max-width: 26px; height: 0%; background: rgba(40, 51, 101, 0.22); border-radius: 6px 6px 0 0; transition: height 0.55s var(--wy-ease-out), background-color 0.4s ease, box-shadow 0.4s ease; }
    #wyWrappedOverlay .wy-s2-col-item.is-shown .wy-s2-col-bar { height: var(--bar-h, 14%); }
    #wyWrappedOverlay .wy-s2-col-item.is-peak-lit .wy-s2-col-bar { background: #283365; box-shadow: 0 4px 12px rgba(40, 51, 101, 0.28); }
    #wyWrappedOverlay .wy-s2-col-item.is-peak-lit .wy-s2-col-val, #wyWrappedOverlay .wy-s2-col-item.is-peak-lit .wy-s2-col-date { color: #283365; font-weight: 800; }
    #wyWrappedOverlay .wy-s2-col-date { font-size: 8.5px; font-weight: 600; margin-top: 4px; color: rgba(40, 51, 101, 0.7); }
    #wyWrappedOverlay .wy-s2-peak-explain { margin: 0; font-size: 12.5px; font-weight: 500; line-height: 1.55; color: #283365; opacity: 0; transform: translateY(8px); transition: opacity 0.65s ease, transform 0.65s ease; }
    #wyWrappedOverlay .wy-s2-peak-explain.is-shown { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s2-peak-explain strong { font-weight: 800; }
    #wyWrappedOverlay .wy-s2-total-block { width: 100%; margin-top: 12px; display: flex; flex-direction: column; align-items: center; opacity: 0; transform: translateY(-70px) scale(1.06); transition: opacity 0.7s var(--wy-ease-out), transform 0.85s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s2-total-block.is-center-spotlight { opacity: 1; transform: translateY(-70px) scale(1.08); }
    #wyWrappedOverlay .wy-s2-total-block.is-settled-bottom { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s2-total-num { font-size: 36px; font-weight: 800; line-height: 1.1; color: #283365; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s2-total-cap { margin: 4px 0 0; max-width: 310px; font-size: 12px; font-weight: 600; line-height: 1.45; color: #283365; opacity: 0; transform: translateY(6px); transition: opacity 0.6s ease, transform 0.6s ease; }
    #wyWrappedOverlay .wy-s2-total-cap.is-shown { opacity: 1; transform: translateY(0); }

    /* Thẻ 4 (slide 3): Chuỗi ngày nổi lửa */
    #wyWrappedOverlay .wy-s3-stage { display: flex; flex-direction: column; align-items: center; gap: 20px; }
    #wyWrappedOverlay .wy-s3-hero { display: flex; align-items: center; justify-content: center; gap: 0px; opacity: 0; transform: translateY(12px); transition: opacity 0.7s var(--wy-ease-out), transform 0.7s var(--wy-ease-out), gap 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s3-hero.is-flame-solo { opacity: 1; transform: translateY(22px); gap: 0px; }
    #wyWrappedOverlay .wy-s3-hero.is-expanded { opacity: 1; transform: translateY(0); gap: 16px; }
    #wyWrappedOverlay .wy-flame-wrap { position: relative; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    #wyWrappedOverlay .wy-flame-wrap--big { width: 86px; height: 100px; transform: scale(1.16); transition: width 0.75s var(--wy-ease-out), height 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s3-hero.is-expanded .wy-flame-wrap--big { width: 72px; height: 84px; transform: scale(1); }
    #wyWrappedOverlay .wy-flame-wrap--small { width: 26px; height: 30px; }
    #wyWrappedOverlay .wy-flame-aura { position: absolute; inset: 6px; border-radius: 50%; background: radial-gradient(circle, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 72%); animation: wyAuraWhite 1.5s ease-in-out infinite; pointer-events: none; }
    #wyWrappedOverlay .wy-flame-wrap--small .wy-flame-aura { inset: -2px; }
    @keyframes wyAuraWhite { 0%, 100% { transform: scale(0.88); opacity: 0.55; } 50% { transform: scale(1.24); opacity: 1; } }
    #wyWrappedOverlay .wy-flame-svg { position: relative; z-index: 2; width: 100%; height: 100%; overflow: visible; transform-origin: center 85%; animation: wyFlameDance 1.35s ease-in-out infinite; }
    #wyWrappedOverlay .wy-flame-wrap--small .wy-flame-svg { animation: wyFlameDanceSmall 1.15s ease-in-out infinite; }
    #wyWrappedOverlay .wy-flame-back { fill: rgba(255, 255, 255, 0.35); transform-origin: center 88%; animation: wyFlameBackSurge 1.25s ease-in-out infinite; }
    #wyWrappedOverlay .wy-flame-main { fill: #ffffff; transform-origin: center 88%; animation: wyFlameMainSurge 1.05s ease-in-out infinite; }
    #wyWrappedOverlay .wy-flame-inner { fill: #283365; opacity: 0.85; transform-origin: center 85%; animation: wyFlameInnerFlicker 0.85s ease-in-out infinite; }
    #wyWrappedOverlay .wy-ember { position: absolute; z-index: 3; border-radius: 50%; background: #ffffff; pointer-events: none; opacity: 0; }
    #wyWrappedOverlay .wy-flame-wrap--big .wy-ember--1 { width: 6px; height: 6px; left: 18px; top: 16px; animation: wyEmber1 1.6s ease-out infinite; }
    #wyWrappedOverlay .wy-flame-wrap--big .wy-ember--2 { width: 5.5px; height: 5.5px; right: 16px; top: 20px; animation: wyEmber2 1.75s ease-out 0.45s infinite; }
    #wyWrappedOverlay .wy-flame-wrap--small .wy-ember--1 { width: 3.5px; height: 3.5px; left: 7px; top: 2px; animation: wyEmberSmall 1.3s ease-out infinite; }
    @keyframes wyFlameDance { 0%, 100% { transform: rotate(-4deg) scale(1, 1); } 35% { transform: rotate(4.5deg) scale(1.05, 0.97); } 70% { transform: rotate(-3deg) scale(0.97, 1.06); } }
    @keyframes wyFlameDanceSmall { 0%, 100% { transform: rotate(-5deg) scale(1); } 50% { transform: rotate(5.5deg) scale(1.1); } }
    @keyframes wyFlameBackSurge { 0%, 100% { transform: scaleY(1) scaleX(1); } 50% { transform: scaleY(1.16) scaleX(1.06); } }
    @keyframes wyFlameMainSurge { 0%, 100% { transform: scaleY(1) scaleX(1); } 50% { transform: scaleY(1.12) scaleX(0.93); } }
    @keyframes wyFlameInnerFlicker { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(0.9, 1.1); } }
    @keyframes wyEmber1 { 0% { opacity: 0; transform: translate(0, 8px) scale(0.5); } 30% { opacity: 0.95; } 100% { opacity: 0; transform: translate(-9px, -22px) scale(0.15); } }
    @keyframes wyEmber2 { 0% { opacity: 0; transform: translate(0, 8px) scale(0.5); } 30% { opacity: 0.9; } 100% { opacity: 0; transform: translate(10px, -24px) scale(0.15); } }
    @keyframes wyEmberSmall { 0% { opacity: 0; transform: translate(0, 3px) scale(0.6); } 35% { opacity: 0.9; } 100% { opacity: 0; transform: translate(3px, -10px) scale(0.1); } }
    #wyWrappedOverlay .wy-s3-count { max-width: 0; opacity: 0; overflow: hidden; font-size: 60px; font-weight: 800; line-height: 1; color: #ffffff; font-variant-numeric: tabular-nums; transform: translateX(10px); transition: max-width 0.75s var(--wy-ease-out), opacity 0.65s ease, transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s3-count.is-shown { max-width: 150px; opacity: 1; transform: translateX(0); }
    #wyWrappedOverlay .wy-s3-explain { margin: 0; max-width: 330px; font-size: 13.5px; font-weight: 500; line-height: 1.65; color: #ffffff; opacity: 0; transform: translateY(12px); transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s3-explain.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s3-explain strong { font-weight: 800; }
    #wyWrappedOverlay .wy-s3-quachay { display: inline-flex; align-items: center; justify-content: center; gap: 8px; opacity: 0; transform: translateY(12px) scale(0.96); transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s3-quachay.is-in { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s3-quachay-txt { font-size: 21px; font-weight: 800; line-height: 1.2; color: #ffffff; }

    /* Thẻ 5 (slide 4) */
    #wyWrappedOverlay .wy-s4-stage { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 18px; }
    #wyWrappedOverlay .wy-s4-step { width: 100%; opacity: 0; transform: translateY(14px); transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s4-step.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s4-bars { width: 100%; display: flex; flex-direction: column; gap: 10px; text-align: left; }
    #wyWrappedOverlay .wy-s4-row { display: grid; grid-template-columns: 86px 1fr 40px; align-items: center; gap: 9px; font-size: 11.5px; font-weight: 600; color: rgba(40, 51, 101, 0.75); transition: color 0.35s ease; }
    #wyWrappedOverlay .wy-s4-track { height: 8px; border-radius: 999px; background: rgba(40, 51, 101, 0.12); overflow: hidden; }
    #wyWrappedOverlay .wy-s4-fill { width: 0%; height: 100%; border-radius: 999px; background: rgba(40, 51, 101, 0.35); transition: width 0.8s var(--wy-ease-out), background-color 0.4s ease; }
    #wyWrappedOverlay .wy-s4-row.is-top.is-highlighted { color: #283365; font-weight: 800; }
    #wyWrappedOverlay .wy-s4-row.is-top.is-highlighted .wy-s4-fill { background: #283365; }
    #wyWrappedOverlay .wy-s4-pct { text-align: right; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s4-peak-lbl { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(40, 51, 101, 0.65); }
    #wyWrappedOverlay .wy-s4-peak-val { margin-top: 4px; font-size: 30px; font-weight: 800; line-height: 1.15; color: #283365; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s4-desc { margin: 0 auto; max-width: 310px; font-size: 13px; font-weight: 500; line-height: 1.6; color: #283365; }

    /* Thẻ 6 (slide 5) */
    #wyWrappedOverlay .wy-s5-stage { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 16px; }
    #wyWrappedOverlay .wy-s5-hero { display: flex; flex-direction: column; align-items: center; opacity: 0; transform: translateY(14px) scale(0.95); transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s5-hero.is-in { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s5-kicker { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255, 255, 255, 0.72); margin-bottom: 3px; }
    #wyWrappedOverlay .wy-s5-num { font-size: 56px; font-weight: 800; line-height: 1; color: #ffffff; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s5-sub { margin-top: 5px; font-size: 13px; font-weight: 600; color: rgba(255, 255, 255, 0.9); }
    #wyWrappedOverlay .wy-s5-grid { width: 100%; display: grid; grid-template-columns: repeat(2, 1fr); gap: 7px; }
    #wyWrappedOverlay .wy-s5-card { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.05); text-align: left; opacity: 0; transform: translateY(10px); transition: opacity 0.4s var(--wy-ease-out), transform 0.4s var(--wy-ease-out), background-color 0.35s ease, border-color 0.35s ease; }
    #wyWrappedOverlay .wy-s5-card.is-shown { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s5-card.is-ticked { background: rgba(255, 255, 255, 0.15); border-color: rgba(255, 255, 255, 0.6); }
    #wyWrappedOverlay .wy-s5-card.is-unticked { opacity: 0.46; }
    #wyWrappedOverlay .wy-s5-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    #wyWrappedOverlay .wy-s5-top { display: flex; align-items: center; gap: 5px; }
    #wyWrappedOverlay .wy-s5-date { font-size: 11.5px; font-weight: 800; color: #ffffff; }
    #wyWrappedOverlay .wy-s5-mult { padding: 1px 5px; border-radius: 999px; font-size: 9px; font-weight: 800; color: #ffffff; background: rgba(255, 255, 255, 0.16); border: 1px solid rgba(255, 255, 255, 0.32); }
    #wyWrappedOverlay .wy-s5-card.is-ticked .wy-s5-mult { background: #ffffff; color: #283365; border-color: #ffffff; }
    #wyWrappedOverlay .wy-s5-time { font-size: 9.5px; font-weight: 600; color: rgba(255, 255, 255, 0.78); font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s5-check { position: relative; width: 21px; height: 21px; border-radius: 50%; flex-shrink: 0; border: 1.5px solid rgba(255, 255, 255, 0.35); display: flex; align-items: center; justify-content: center; transition: background-color 0.3s ease, border-color 0.3s ease, transform 0.35s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s5-card.is-ticked .wy-s5-check { background: #ffffff; border-color: #ffffff; transform: scale(1.06); }
    #wyWrappedOverlay .wy-s5-card.is-ticked .wy-s5-check::after { content: ''; width: 5px; height: 8.5px; border-right: 2.2px solid #283365; border-bottom: 2.2px solid #283365; transform: rotate(42deg) translate(-0.5px, -0.5px); }
    #wyWrappedOverlay .wy-s5-card.is-unticked .wy-s5-check::after { content: ''; width: 7px; height: 1.5px; background: rgba(255, 255, 255, 0.45); }

    /* Thẻ 7 (slide 6) */
    #wyWrappedOverlay .wy-s6-fireworks { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 12; }
    #wyWrappedOverlay .wy-s6-burst { position: absolute; width: 6px; height: 6px; border-radius: 50%; opacity: 0; }
    #wyWrappedOverlay .wy-s6-stage { position: relative; z-index: 2; width: 100%; display: flex; flex-direction: column; align-items: center; gap: 16px; }
    #wyWrappedOverlay .wy-s6-chart { width: 100%; height: 170px; display: flex; align-items: flex-end; justify-content: space-between; gap: 4px; padding: 24px 2px 6px; border-bottom: 1.5px solid rgba(40, 51, 101, 0.22); opacity: 0; transform: translateY(10px); transition: opacity 0.5s ease, transform 0.5s ease; }
    #wyWrappedOverlay .wy-s6-chart.is-visible { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s6-col { position: relative; flex: 1; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; opacity: 0; transform: translateY(8px); transition: opacity 0.3s ease, transform 0.3s ease; }
    #wyWrappedOverlay .wy-s6-col.is-shown { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s6-col.is-bouncing .wy-s6-bar { animation: wyBarHop 0.44s var(--wy-ease-spring); }
    @keyframes wyBarHop { 0% { transform: translateY(0) scaleX(1); } 45% { transform: translateY(-10px) scaleX(1.06); } 100% { transform: translateY(0) scaleX(1); } }
    #wyWrappedOverlay .wy-s6-medal { position: absolute; top: -22px; left: 50%; transform: translateX(-50%) translateY(-8px) scale(0.5); opacity: 0; display: inline-flex; flex-direction: column; align-items: center; transition: opacity 0.4s var(--wy-ease-out), transform 0.5s var(--wy-ease-spring); }
    #wyWrappedOverlay .wy-s6-medal.is-worn { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s6-ribbon { width: 9px; height: 5px; background: rgba(40, 51, 101, 0.45); clip-path: polygon(0 0, 100% 0, 82% 100%, 50% 65%, 18% 100%); margin-bottom: -2px; }
    #wyWrappedOverlay .wy-s6-badge { min-width: 19px; height: 19px; padding: 0 3px; border-radius: 999px; background: #283365; color: #ffffff; border: 1.5px solid #ffffff; font-size: 9px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
    #wyWrappedOverlay .wy-s6-bar { width: 100%; max-width: 22px; height: 0%; border-radius: 6px 6px 0 0; background: #d5d9e2; transition: height 0.48s var(--wy-ease-out), background-color 0.28s ease, box-shadow 0.28s ease; }
    #wyWrappedOverlay .wy-s6-col.is-shown .wy-s6-bar { height: var(--bar-h, 20%); }
    #wyWrappedOverlay .wy-s6-col.is-swept .wy-s6-bar { background: #6c79a8; }
    #wyWrappedOverlay .wy-s6-col.is-final-top .wy-s6-bar { background: #283365; box-shadow: 0 5px 14px rgba(40, 51, 101, 0.3); }
    #wyWrappedOverlay .wy-s6-num { margin-top: 5px; font-size: 9.5px; font-weight: 700; color: #8a92a6; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s6-col.is-swept .wy-s6-num, #wyWrappedOverlay .wy-s6-col.is-final-top .wy-s6-num { color: #283365; font-weight: 800; }
    #wyWrappedOverlay .wy-s6-callout { display: flex; flex-direction: column; align-items: center; gap: 6px; opacity: 0; transform: translateY(12px) scale(0.96); transition: opacity 0.65s var(--wy-ease-out), transform 0.7s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s6-callout.is-in { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s6-top-word { font-size: 34px; font-weight: 800; line-height: 1.08; letter-spacing: 0.04em; color: #283365; }
    #wyWrappedOverlay .wy-s6-title-cap { margin: 0; max-width: 300px; font-size: 13px; font-weight: 700; line-height: 1.5; color: #283365; }
    #wyWrappedOverlay .wy-s6-outside { display: none; flex-direction: column; align-items: center; gap: 10px; opacity: 0; transform: translateY(12px) scale(0.96); transition: opacity 0.7s var(--wy-ease-out), transform 0.7s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s6-outside.is-visible { display: flex; }
    #wyWrappedOverlay .wy-s6-outside.is-in { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s6-pct { font-size: 54px; font-weight: 800; line-height: 1.05; color: #283365; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s6-pct-desc { margin: 0; max-width: 300px; font-size: 13.5px; font-weight: 500; line-height: 1.6; color: #283365; }

    /* Thẻ 8 (slide 7) */
    #wyWrappedOverlay .wy-s7-stage { display: flex; flex-direction: column; align-items: center; gap: 18px; }
    #wyWrappedOverlay .wy-s7-hero { opacity: 0; transform: translateY(14px) scale(0.95); transition: opacity 0.7s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s7-hero.is-in { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s7-hm { font-size: 36px; font-weight: 800; line-height: 1.15; letter-spacing: -0.02em; color: #ffffff; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s7-explain { margin: 0; max-width: 310px; font-size: 14px; font-weight: 500; line-height: 1.65; color: #ffffff; opacity: 0; transform: translateY(12px); transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s7-explain.is-in { opacity: 1; transform: translateY(0); }

    /* Thẻ 9 (slide 8) */
    #wyWrappedOverlay .wy-s8-stage { position: relative; width: 100%; min-height: 210px; display: flex; align-items: center; justify-content: center; }
    #wyWrappedOverlay .wy-s8-screen { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 0 8px; opacity: 0; transform: translateY(14px) scale(0.97); pointer-events: none; transition: opacity 0.75s var(--wy-ease-out), transform 0.75s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s8-screen.is-active { opacity: 1; transform: translateY(0) scale(1); }
    #wyWrappedOverlay .wy-s8-screen.is-out { opacity: 0; transform: translateY(-14px) scale(0.97); }
    #wyWrappedOverlay .wy-s8-text { margin: 0; max-width: 310px; font-size: 18px; font-weight: 700; line-height: 1.6; color: #283365; }
    #wyWrappedOverlay .wy-s8-text--final { font-size: 19.5px; font-weight: 800; }

    /* Thẻ 10 (slide 9) */
    #wyWrappedOverlay .wy-s9-stage { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 14px; }
    #wyWrappedOverlay .wy-s9-header { display: flex; flex-direction: column; align-items: center; gap: 3px; }
    #wyWrappedOverlay .wy-s9-recorded, #wyWrappedOverlay .wy-s9-role, #wyWrappedOverlay .wy-s9-name { opacity: 0; transform: translateY(10px); transition: opacity 0.55s var(--wy-ease-out), transform 0.55s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s9-recorded.is-in, #wyWrappedOverlay .wy-s9-role.is-in, #wyWrappedOverlay .wy-s9-name.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s9-recorded { font-size: 11px; font-weight: 700; letter-spacing: 0.14em; color: rgba(255, 255, 255, 0.7); }
    #wyWrappedOverlay .wy-s9-role { font-size: 13.5px; font-weight: 700; color: rgba(255, 255, 255, 0.9); }
    #wyWrappedOverlay .wy-s9-name { margin: 2px 0 0; font-size: 24px; font-weight: 800; line-height: 1.15; color: #ffffff; }
    #wyWrappedOverlay .wy-s9-card { width: 100%; padding: 18px 14px 16px; border-radius: 20px; border: 1.5px solid rgba(255, 255, 255, 0.24); background: rgba(255, 255, 255, 0.06); display: flex; flex-direction: column; gap: 12px; opacity: 0; transform: translateY(12px); transition: opacity 0.65s var(--wy-ease-out), transform 0.65s var(--wy-ease-out); }
    #wyWrappedOverlay .wy-s9-card.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s9-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding-bottom: 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.16); }
    #wyWrappedOverlay .wy-s9-cell { display: flex; flex-direction: column; align-items: center; gap: 3px; opacity: 0; transform: translateY(8px); transition: opacity 0.45s ease, transform 0.45s ease; }
    #wyWrappedOverlay .wy-s9-cell.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s9-lbl { font-size: 9.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(255, 255, 255, 0.68); }
    #wyWrappedOverlay .wy-s9-val { font-size: 16.5px; font-weight: 800; color: #ffffff; font-variant-numeric: tabular-nums; }
    #wyWrappedOverlay .wy-s9-team { display: flex; flex-direction: column; align-items: center; gap: 3px; opacity: 0; transform: translateY(8px); transition: opacity 0.5s ease, transform 0.5s ease; }
    #wyWrappedOverlay .wy-s9-team.is-in { opacity: 1; transform: translateY(0); }
    #wyWrappedOverlay .wy-s9-team-cap { font-size: 9.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255, 255, 255, 0.68); }
    #wyWrappedOverlay .wy-s9-team-name { font-size: 15px; font-weight: 800; color: #ffffff; }
    #wyWrappedOverlay .wy-s9-stamp-zone { width: 100%; min-height: 54px; display: flex; align-items: center; justify-content: flex-end; pointer-events: none; }
    #wyWrappedOverlay .wy-s9-stamp { display: inline-flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px 13px; border: 2px solid #ffffff; border-radius: 10px; background: rgba(255, 255, 255, 0.12); color: #ffffff; opacity: 0; transform: translateY(-22px) scale(1.85) rotate(-18deg); }
    #wyWrappedOverlay .wy-s9-stamp.is-stamped { animation: wyStampRight 0.52s var(--wy-ease-out) forwards; }
    #wyWrappedOverlay .wy-s9-stamp-sub { font-size: 7.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(255, 255, 255, 0.85); }
    #wyWrappedOverlay .wy-s9-stamp-title { margin-top: 2px; font-size: 14.5px; font-weight: 800; letter-spacing: 0.04em; color: #ffffff; }
    @keyframes wyStampRight { 0% { opacity: 0; transform: translateY(-22px) scale(1.85) rotate(-18deg); } 62% { opacity: 1; transform: translateY(2px) scale(0.94) rotate(-6deg); } 82% { opacity: 1; transform: translateY(-1px) scale(1.03) rotate(-8deg); } 100% { opacity: 1; transform: translateY(0) scale(1) rotate(-7deg); } }

    #wyWrappedOverlay .wy-controls {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-shrink: 0;
    }
    #wyWrappedOverlay .wy-ctrl-btn {
      appearance: none;
      -webkit-appearance: none;
      border-radius: 999px;
      padding: 7px 12px;
      margin: 0;
      font-family: inherit;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.2;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.34);
      transition: background-color 0.25s ease, color 0.25s ease, opacity 0.25s ease;
    }
    #wyWrappedOverlay[data-theme="light"] .wy-ctrl-btn {
      background: #ffffff;
      color: #283365;
      border: 1px solid rgba(40, 51, 101, 0.24);
    }
    #wyWrappedOverlay .wy-ctrl-btn:disabled { opacity: 0.35; cursor: default; }
  `
  document.head.appendChild(style)
}

function buildOverlayDom() {
  let el = document.getElementById('wyWrappedOverlay')
  if (el) el.remove()

  el = document.createElement('div')
  el.id = 'wyWrappedOverlay'
  el.className = 'wy-overlay'
  el.setAttribute('data-theme', 'dark')

  el.innerHTML = `
    <div class="wy-modal" role="dialog" aria-modal="true" aria-label="WeYoung 2026 Wrapped">
      <nav class="wy-top-bar" aria-label="Tiến trình thẻ">
        <div class="wy-step-list" id="wyStepList"></div>
        <button type="button" class="wy-close-btn" id="wyCloseBtn">Đóng</button>
      </nav>

      <main class="wy-stack-stage">
        <div class="wy-deck" id="wyDeck">
          <!-- Thẻ 1 (slide 0): wy-intro -->
          <article class="wy-card wy-card--dark" data-slide="0" data-theme="dark">
            <div class="wy-card-inner">
              <div class="wy-intro" id="wyIntro">
                <p class="wy-s0-wrapped wy-s0-anim">Wrapped</p>
                <h1 class="wy-s0-brand wy-s0-anim">Weyoung 2026</h1>
                <p class="wy-s0-sub wy-s0-anim">của bạn và chúng ta</p>
              </div>
            </div>
          </article>

          <!-- Thẻ 2 (slide 1): Dấu mốc gia nhập & Vote đầu tiên -->
          <article class="wy-card wy-card--light" data-slide="1" data-theme="light">
            <div class="wy-card-inner wy-s2-stage">
              <section class="wy-solo-view" id="wySoloView">
                <div class="wy-clock" id="wyClock">00:00</div>
                <div class="wy-date" id="wyDate"></div>
                <p class="wy-explain" id="wyExplain"></p>
              </section>

              <section class="wy-final-view" id="wyFinalView">
                <div class="wy-final-top" id="wyFinalTop">
                  <div class="wy-final-time" id="wyFinalTime1"></div>
                  <div class="wy-final-date" id="wyFinalDate1"></div>
                  <p class="wy-final-desc" id="wyFinalDesc1"></p>
                </div>

                <div class="wy-final-line" id="wyFinalLine"></div>

                <div class="wy-final-bottom" id="wyFinalBottom">
                  <div class="wy-final-time" id="wyFinalTime2"></div>
                  <div class="wy-final-date" id="wyFinalDate2"></div>
                  <p class="wy-final-desc" id="wyFinalDesc2"></p>
                </div>
              </section>
            </div>
          </article>

          <!-- Thẻ 3 (slide 2): Nhìn lại hành trình qua chuỗi ngày -->
          <article class="wy-card wy-card--light" data-slide="2" data-theme="light">
            <div class="wy-card-inner wy-s2-wrap">
              <div class="wy-s2-intro" id="wyS2Intro">Nhìn lại chuỗi ngày đã đồng hành cùng nhé.</div>
              <div class="wy-s2-body" id="wyS2Body">
                <div class="wy-s2-chart-sec" id="wyS2ChartSec">
                  <div class="wy-s2-col-chart" id="wyS2ColChart"></div>
                  <p class="wy-s2-peak-explain" id="wyS2PeakExplain"></p>
                </div>
                <div class="wy-s2-total-block" id="wyS2TotalBlock">
                  <div class="wy-s2-total-num" id="wyS2TotalNum">0</div>
                  <p class="wy-s2-total-cap" id="wyS2TotalCap">Là số vote của bạn được ghi nhận tại Đại hội Cổ Đông.</p>
                </div>
              </div>
            </div>
          </article>

          <!-- Thẻ 4 (slide 3): Chuỗi ngày nổi lửa -->
          <article class="wy-card wy-card--dark" data-slide="3" data-theme="dark">
            <div class="wy-card-inner wy-s3-stage">
              <div class="wy-s3-hero" id="wyS3Hero">
                <div class="wy-flame-wrap wy-flame-wrap--big" aria-hidden="true">
                  <span class="wy-flame-aura"></span>
                  <span class="wy-ember wy-ember--1"></span>
                  <span class="wy-ember wy-ember--2"></span>
                  <svg class="wy-flame-svg" viewBox="0 0 48 56">
                    <path class="wy-flame-back" d="M29 3C29 3 43 15.5 43 31C43 43.2 33.8 52 22.5 52C12.5 52 6 44.5 6 35C6 28 10.5 22.5 14 19.5C13 24.5 16 27.5 18.5 26.5C16.5 18 22 9.5 29 3Z" />
                    <path class="wy-flame-main" d="M25.5 7C25.5 7 37 17.5 37 31C37 41.8 29.5 49.5 20.5 49.5C12.2 49.5 7 42.8 7 34.2C7 27.5 11.2 22.5 14.2 19.5C13.2 24.2 16.2 27 18.5 26C16.2 18.8 20.8 11.8 25.5 7Z" />
                    <path class="wy-flame-inner" d="M23 25C23 25 28.5 30.2 28.5 37C28.5 42 24.8 45.5 20.5 45.5C16.5 45.5 14 42.4 14 38.4C14 35 16.2 32.6 17.8 31.2C17.3 33.5 18.8 35 20.2 34.5C19 31 21 27.4 23 25Z" />
                  </svg>
                </div>
                <div class="wy-s3-count" id="wyS3Count">0</div>
              </div>
              <p class="wy-s3-explain" id="wyS3Explain"></p>
              <div class="wy-s3-quachay" id="wyS3Quachay">
                <span class="wy-s3-quachay-txt">Quá cháy</span>
                <div class="wy-flame-wrap wy-flame-wrap--small" aria-hidden="true">
                  <span class="wy-flame-aura"></span>
                  <span class="wy-ember wy-ember--1"></span>
                  <svg class="wy-flame-svg" viewBox="0 0 48 56">
                    <path class="wy-flame-back" d="M29 3C29 3 43 15.5 43 31C43 43.2 33.8 52 22.5 52C12.5 52 6 44.5 6 35C6 28 10.5 22.5 14 19.5C13 24.5 16 27.5 18.5 26.5C16.5 18 22 9.5 29 3Z" />
                    <path class="wy-flame-main" d="M25.5 7C25.5 7 37 17.5 37 31C37 41.8 29.5 49.5 20.5 49.5C12.2 49.5 7 42.8 7 34.2C7 27.5 11.2 22.5 14.2 19.5C13.2 24.2 16.2 27 18.5 26C16.2 18.8 20.8 11.8 25.5 7Z" />
                    <path class="wy-flame-inner" d="M23 25C23 25 28.5 30.2 28.5 37C28.5 42 24.8 45.5 20.5 45.5C16.5 45.5 14 42.4 14 38.4C14 35 16.2 32.6 17.8 31.2C17.3 33.5 18.8 35 20.2 34.5C19 31 21 27.4 23 25Z" />
                  </svg>
                </div>
              </div>
            </div>
          </article>

          <!-- Thẻ 5 (slide 4) -->
          <article class="wy-card wy-card--light" data-slide="4" data-theme="light">
            <div class="wy-card-inner wy-s4-stage">
              <div class="wy-s4-step" id="wyS4BarsWrap">
                <div class="wy-s4-bars" id="wyS4Bars"></div>
              </div>
              <div class="wy-s4-step" id="wyS4PeakWrap">
                <div class="wy-s4-peak-lbl">Khung giờ năng nổ nhất</div>
                <div class="wy-s4-peak-val" id="wyS4PeakVal">21:00 – 23:59</div>
              </div>
              <p class="wy-s4-step wy-s4-desc" id="wyS4Desc"></p>
            </div>
          </article>

          <!-- Thẻ 6 (slide 5) -->
          <article class="wy-card wy-card--dark" data-slide="5" data-theme="dark">
            <div class="wy-card-inner wy-s5-stage">
              <div class="wy-s5-hero" id="wyS5Hero">
                <div class="wy-s5-kicker">Ở khung giờ bão với</div>
                <div class="wy-s5-num" id="wyS5Num">0</div>
                <div class="wy-s5-sub">lần điểm danh</div>
              </div>
              <div class="wy-s5-grid" id="wyS5Grid"></div>
            </div>
          </article>

          <!-- Thẻ 7 (slide 6) -->
          <article class="wy-card wy-card--light" data-slide="6" data-theme="light">
            <div class="wy-s6-fireworks" id="wyS6Fireworks" aria-hidden="true"></div>
            <div class="wy-card-inner wy-s6-stage">
              <div id="wyS6Top10View" style="width:100%;display:flex;flex-direction:column;align-items:center;gap:14px;">
                <div class="wy-s6-chart" id="wyS6Chart"></div>
                <div class="wy-s6-callout" id="wyS6Callout">
                  <div class="wy-s6-top-word" id="wyS6TopWord">TOP 3</div>
                  <p class="wy-s6-title-cap">Cổ Đông chăm chỉ tiêu biểu của Đại hội Cổ đông</p>
                </div>
              </div>
              <div class="wy-s6-outside" id="wyS6Outside">
                <div class="wy-s6-pct" id="wyS6Pct">0%</div>
                <p class="wy-s6-pct-desc" id="wyS6PctDesc"></p>
              </div>
            </div>
          </article>

          <!-- Thẻ 8 (slide 7) -->
          <article class="wy-card wy-card--dark" data-slide="7" data-theme="dark">
            <div class="wy-card-inner wy-s7-stage">
              <div class="wy-s7-hero" id="wyS7Hero">
                <div class="wy-s7-hm" id="wyS7Duration">0 phút</div>
              </div>
              <p class="wy-s7-explain" id="wyS7Explain"></p>
            </div>
          </article>

          <!-- Thẻ 9 (slide 8) -->
          <article class="wy-card wy-card--light" data-slide="8" data-theme="light">
            <div class="wy-card-inner wy-s8-stage">
              <div class="wy-s8-screen" id="wyS8Line1">
                <p class="wy-s8-text">Cảm ơn bạn vì đã là một trong những người làm tường thành giữ cửa cho Mason Nguyễn.</p>
              </div>
              <div class="wy-s8-screen" id="wyS8Line2">
                <p class="wy-s8-text">Cảm ơn bạn vì vẫn giữ niềm tin và nỗ lực đến những giây phút cuối cùng.</p>
              </div>
              <div class="wy-s8-screen" id="wyS8Final">
                <p class="wy-s8-text wy-s8-text--final">Cảm ơn bạn vì đã chọn về <br>
                phe của Mason Nguyễn.</p>
              </div>
            </div>
          </article>

          <!-- Thẻ 10 (slide 9) -->
          <article class="wy-card wy-card--dark" data-slide="9" data-theme="dark">
            <div class="wy-card-inner wy-s9-stage">
              <header class="wy-s9-header">
                <div class="wy-s9-recorded" id="wyS9Recorded">Đã ghi nhận</div>
                <div class="wy-s9-role" id="wyS9Role">Cổ Đông</div>
                <h2 class="wy-s9-name" id="wyS9Name">Mason Nguyễn</h2>
              </header>
              <div class="wy-s9-card" id="wyS9Card">
                <div class="wy-s9-grid">
                  <div class="wy-s9-cell" id="wyS9CellTop">
                    <span class="wy-s9-lbl">Thứ hạng</span>
                    <span class="wy-s9-val" id="wyS9ValTop">TOP 3</span>
                  </div>
                  <div class="wy-s9-cell" id="wyS9CellHours">
                    <span class="wy-s9-lbl">Đầu tư</span>
                    <span class="wy-s9-val" id="wyS9ValHours">0p</span>
                  </div>
                  <div class="wy-s9-cell" id="wyS9CellVotes">
                    <span class="wy-s9-lbl">Số vốn</span>
                    <span class="wy-s9-val" id="wyS9ValVotes">0</span>
                  </div>
                </div>
                <div class="wy-s9-team" id="wyS9Team">
                  <span class="wy-s9-team-cap">Thành viên team</span>
                  <span class="wy-s9-team-name" id="wyS9ValTeam">Đại hội Cổ Đông</span>
                </div>
                <div class="wy-s9-stamp-zone" aria-hidden="true">
                  <div class="wy-s9-stamp" id="wyS9Stamp">
                    <span class="wy-s9-stamp-sub">Chứng nhận</span>
                    <span class="wy-s9-stamp-title">Cổ Đông Vuýp</span>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </main>

      <div class="wy-controls">
        <button type="button" class="wy-ctrl-btn" id="wyPrevBtn" disabled>Trước</button>
        <button type="button" class="wy-ctrl-btn" id="wyReplayBtn">Chạy lại</button>
        <button type="button" class="wy-ctrl-btn" id="wyDownloadBtn" style="display:none;">Tải Wrapped</button>
        <button type="button" class="wy-ctrl-btn" id="wyNextBtn">Sau</button>
      </div>
    </div>
  `

  document.body.appendChild(el)
  return el
}

let controller = null

export function getWrappedController() {
  if (controller) return controller

  ensureWrappedStyles()
  const overlay = buildOverlayDom()
  const stepListEl = overlay.querySelector('#wyStepList')
  const deck = overlay.querySelector('#wyDeck')
  const allCards = Array.from(deck.querySelectorAll('.wy-card'))
  const prevBtn = overlay.querySelector('#wyPrevBtn')
  const nextBtn = overlay.querySelector('#wyNextBtn')
  const replayBtn = overlay.querySelector('#wyReplayBtn')
  const downloadBtn = overlay.querySelector('#wyDownloadBtn')
  const closeBtn = overlay.querySelector('#wyCloseBtn')

  let visibleSlides = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  let currentPos = 0
  let wrappedData = null
  let currentUser = null
  let animTimeouts = []
  let animIntervals = []
  let animRafs = []

  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN')
  const pad2 = (n) => String(n).padStart(2, '0')

  function clearTimers() {
    animTimeouts.forEach((id) => clearTimeout(id))
    animIntervals.forEach((id) => clearInterval(id))
    animRafs.forEach((id) => cancelAnimationFrame(id))
    animTimeouts = []
    animIntervals = []
    animRafs = []
  }

  function later(fn, ms) {
    animTimeouts.push(setTimeout(fn, ms))
  }

  function countAnim(el, target, durationMs, formatter = (v) => String(v)) {
    const start = performance.now()
    function step(now) {
      const p = Math.min(1, (now - start) / durationMs)
      const eased = 1 - Math.pow(1 - p, 3)
      el.textContent = formatter(Math.round(target * eased))
      if (p < 1) animRafs.push(requestAnimationFrame(step))
      else el.textContent = formatter(target)
    }
    animRafs.push(requestAnimationFrame(step))
  }

  function syncMemberDownloadButton() {
  downloadBtn.style.display = 'inline-flex'
}

  function downloadCurrentCardPng() {
    const activeSlide = visibleSlides[currentPos]
    const card = allCards[activeSlide]
    if (!card) return

    const isDark = card.dataset.theme === 'dark'
    const canvas = document.createElement('canvas')
    const width = 820
    const height = 1360
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    ctx.fillStyle = isDark ? '#283365' : '#ffffff'
    ctx.fillRect(0, 0, width, height)

    ctx.textAlign = 'center'
    ctx.fillStyle = isDark ? '#ffffff' : '#283365'

    const lines = String(card.innerText || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)

    let y = 260
    lines.forEach((line, idx) => {
      ctx.font = idx === 0
        ? '800 54px Montserrat, system-ui, sans-serif'
        : '600 32px Montserrat, system-ui, sans-serif'
      ctx.fillText(line.slice(0, 46), width / 2, y)
      y += idx === 0 ? 84 : 52
    })

    const link = document.createElement('a')
    link.download = `weyoung-2026-wrapped-the-${currentPos + 1}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  function rebuildSteps() {
    const hasStreak = Number(wrappedData?.streak || 0) > 0
    visibleSlides = hasStreak
      ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      : [0, 1, 2, 4, 5, 6, 7, 8, 9]

    allCards.forEach((card, slideIdx) => {
      card.style.display = visibleSlides.includes(slideIdx) ? 'flex' : 'none'
    })

    stepListEl.innerHTML = visibleSlides
      .map(
        (_, pos) => `
          <button type="button" class="wy-step-seg" data-pos="${pos}" aria-label="Thẻ ${pos + 1}">
            <span class="wy-step-seg-line"></span>
          </button>
        `
      )
      .join('')

    stepListEl.querySelectorAll('.wy-step-seg').forEach((seg) => {
      seg.addEventListener('click', () => setActivePos(Number(seg.dataset.pos)))
    })
  }

  function playCardAnimation(slideIdx) {
    if (!wrappedData) return
    clearTimers()

    // Thẻ 1 (slide 0): wy-intro
    if (slideIdx === 0) {
      const items = Array.from(overlay.querySelectorAll('#wyIntro .wy-s0-anim'))
      const delays = [200, 650, 1150]
      items.forEach((el) => el.classList.remove('is-in'))
      items.forEach((el, idx) => {
        later(() => el.classList.add('is-in'), delays[idx] ?? idx * 500)
      })
      return
    }

    // Thẻ 2 (slide 1): Dấu mốc gia nhập & Vote đầu tiên
    if (slideIdx === 1) {
      const soloView = overlay.querySelector('#wySoloView')
      const clockEl = overlay.querySelector('#wyClock')
      const dateEl = overlay.querySelector('#wyDate')
      const explainEl = overlay.querySelector('#wyExplain')

      const finalView = overlay.querySelector('#wyFinalView')
      const finalTop = overlay.querySelector('#wyFinalTop')
      const finalLine = overlay.querySelector('#wyFinalLine')
      const finalBottom = overlay.querySelector('#wyFinalBottom')

      const joinExplain = 'là khoảnh khắc đầu tiên quý Cổ Đông gia nhập vào Đại hội Cổ Đông.'
      const firstVoteExplain = 'là thời điểm những lượt vote đầu tiên của bạn gửi đến Mason Nguyễn tại Weyoung 2026 ở Đại hội Cổ Đông.'

      overlay.querySelector('#wyFinalTime1').textContent = wrappedData.joinedTime
      overlay.querySelector('#wyFinalDate1').textContent = wrappedData.joinedDate
      overlay.querySelector('#wyFinalDesc1').textContent = joinExplain

      overlay.querySelector('#wyFinalTime2').textContent = wrappedData.firstVoteTime
      overlay.querySelector('#wyFinalDate2').textContent = wrappedData.firstVoteDate
      overlay.querySelector('#wyFinalDesc2').textContent = firstVoteExplain

      finalView.classList.remove('is-visible')
      finalTop.classList.remove('is-in')
      finalLine.classList.remove('is-in')
      finalBottom.classList.remove('is-settled')
      soloView.style.display = 'flex'

      function rollClock(targetStr, durationMs, onSettled) {
        const parts = String(targetStr || '00:00').split(':')
        const th = parseInt(parts[0], 10)
        const tm = parseInt(parts[1], 10)
        if (Number.isNaN(th) || Number.isNaN(tm)) {
          clockEl.textContent = targetStr || '--:--'
          if (onSettled) onSettled()
          return
        }
        const start = performance.now()
        const iv = setInterval(() => {
          const p = Math.min(1, (performance.now() - start) / durationMs)
          if (p >= 1) {
            clockEl.textContent = `${pad2(th)}:${pad2(tm)}`
            clearInterval(iv)
            if (onSettled) onSettled()
            return
          }
          clockEl.textContent = `${pad2(Math.floor(Math.random() * 24))}:${pad2(Math.floor(Math.random() * 60))}`
        }, 45)
        animIntervals.push(iv)
      }

      function showMoment({ time, date, explain }, startDelay, hideAtEnd) {
        later(() => {
          soloView.style.display = 'flex'
          soloView.classList.remove('is-active')
          clockEl.classList.remove('is-lifted')
          dateEl.classList.remove('is-shown')
          explainEl.classList.remove('is-shown')

          later(() => {
            clockEl.textContent = '00:00'
            dateEl.textContent = date
            explainEl.textContent = explain
            soloView.classList.add('is-active')

            rollClock(time, 950, () => {
              later(() => clockEl.classList.add('is-lifted'), 250)
              later(() => dateEl.classList.add('is-shown'), 850)
              later(() => explainEl.classList.add('is-shown'), 1350)
            })
          }, 250)
        }, startDelay)

        if (hideAtEnd) {
          later(() => {
            soloView.classList.remove('is-active')
          }, hideAtEnd)
        }
      }

      showMoment(
        { time: wrappedData.joinedTime, date: wrappedData.joinedDate, explain: joinExplain },
        0,
        3850
      )

      showMoment(
        { time: wrappedData.firstVoteTime, date: wrappedData.firstVoteDate, explain: firstVoteExplain },
        4150,
        null
      )

      later(() => {
        soloView.style.display = 'none'
        finalView.classList.add('is-visible')

        requestAnimationFrame(() => {
          finalTop.classList.add('is-in')
          finalLine.classList.add('is-in')
          requestAnimationFrame(() => {
            finalBottom.classList.add('is-settled')
          })
        })
      }, 8100)
      return
    }

    // Thẻ 3 (slide 2): Nhìn lại hành trình qua chuỗi ngày
    if (slideIdx === 2) {
      const intro = overlay.querySelector('#wyS2Intro')
      const bodyEl = overlay.querySelector('#wyS2Body')
      const chartSec = overlay.querySelector('#wyS2ChartSec')
      const colChart = overlay.querySelector('#wyS2ColChart')
      const peakExplain = overlay.querySelector('#wyS2PeakExplain')
      const totalBlock = overlay.querySelector('#wyS2TotalBlock')
      const totalNum = overlay.querySelector('#wyS2TotalNum')
      const totalCap = overlay.querySelector('#wyS2TotalCap')

      peakExplain.innerHTML =
        `Trải qua <strong>${fmt(wrappedData.daysCount)}</strong> ngày, đạt đỉnh tại <strong>${wrappedData.peakDay}</strong> với số vote <strong>${fmt(wrappedData.peakVotes)}</strong>.`

      const daily = Array.isArray(wrappedData.dailyVotes) ? wrappedData.dailyVotes : []
      const maxVotes = Math.max(1, ...daily.map((d) => Number(d.votes || 0)))
      colChart.innerHTML = daily
        .map((item) => {
          const v = Number(item.votes || 0)
          const pct = Math.max(14, Math.round((v / maxVotes) * 100))
          const isPeak = v === maxVotes && v > 0
          return `
            <div class="wy-s2-col-item${isPeak ? ' is-peak' : ''}">
              <span class="wy-s2-col-val">${fmt(v)}</span>
              <div class="wy-s2-col-bar" style="--bar-h:${pct}%"></div>
              <span class="wy-s2-col-date">${item.day}</span>
            </div>
          `
        })
        .join('')

      intro.className = 'wy-s2-intro'
      bodyEl.classList.remove('is-active')
      chartSec.classList.remove('is-dimmed')
      peakExplain.classList.remove('is-shown')
      totalBlock.className = 'wy-s2-total-block'
      totalCap.classList.remove('is-shown')
      totalNum.textContent = '0'

      later(() => intro.classList.add('is-shown'), 150)
      later(() => {
        intro.classList.remove('is-shown')
        intro.classList.add('is-out')
      }, 1700)

      later(() => {
        bodyEl.classList.add('is-active')
        const cols = Array.from(colChart.querySelectorAll('.wy-s2-col-item'))
        const stepMs = 115
        cols.forEach((col, i) => later(() => col.classList.add('is-shown'), i * stepMs))

        const doneMs = cols.length * stepMs + 400
        later(() => {
          cols.forEach((c) => {
            if (c.classList.contains('is-peak')) c.classList.add('is-peak-lit')
          })
        }, doneMs)

        later(() => peakExplain.classList.add('is-shown'), doneMs + 360)

        const spotMs = doneMs + 1600
        later(() => {
          chartSec.classList.add('is-dimmed')
          totalBlock.classList.add('is-center-spotlight')
          countAnim(totalNum, wrappedData.totalVotes, 900, (v) => fmt(v))
        }, spotMs)

        later(() => totalCap.classList.add('is-shown'), spotMs + 650)

        later(() => {
          chartSec.classList.remove('is-dimmed')
          totalBlock.classList.remove('is-center-spotlight')
          totalBlock.classList.add('is-settled-bottom')
        }, spotMs + 2100)
      }, 2250)
      return
    }

    // Thẻ 4 (slide 3): Chuỗi ngày nổi lửa
    if (slideIdx === 3) {
      const hero = overlay.querySelector('#wyS3Hero')
      const countEl = overlay.querySelector('#wyS3Count')
      const explain = overlay.querySelector('#wyS3Explain')
      const quachay = overlay.querySelector('#wyS3Quachay')

      explain.innerHTML =
        `Với <strong>${wrappedData.streak}</strong> lần nổi lửa, bạn đã có <strong>${wrappedData.streak}</strong> ngày liên tục vote hơn 200 acc.`

      hero.className = 'wy-s3-hero'
      countEl.classList.remove('is-shown')
      explain.classList.remove('is-in')
      quachay.classList.remove('is-in')
      countEl.textContent = '0'

      later(() => hero.classList.add('is-flame-solo'), 160)
      later(() => {
        hero.classList.remove('is-flame-solo')
        hero.classList.add('is-expanded')
        countEl.classList.add('is-shown')
        countAnim(countEl, wrappedData.streak, 700)
      }, 1100)
      later(() => explain.classList.add('is-in'), 2000)
      later(() => quachay.classList.add('is-in'), 2750)
      return
    }

    if (slideIdx === 4) {
      const barsWrap = overlay.querySelector('#wyS4BarsWrap')
      const peakWrap = overlay.querySelector('#wyS4PeakWrap')
      const desc = overlay.querySelector('#wyS4Desc')
      const barsEl = overlay.querySelector('#wyS4Bars')

      overlay.querySelector('#wyS4PeakVal').textContent = wrappedData.peakRange
      desc.innerHTML =
        `Đây là khung giờ bạn hoạt động sung sức và đều đặn nhất để đồng hành cùng <strong>Mason Nguyễn</strong> tại <strong>Weyoung 2026</strong>.`

      const slots = Array.isArray(wrappedData.hourSlots) ? wrappedData.hourSlots : []
      const maxPct = Math.max(0, ...slots.map((s) => Number(s.pct || 0)))
      barsEl.innerHTML = slots
        .map((s) => {
          const p = Number(s.pct || 0)
          const isTop = maxPct > 0 && p === maxPct
          return `
            <div class="wy-s4-row${isTop ? ' is-top' : ''}">
              <span>${s.label}</span>
              <div class="wy-s4-track"><div class="wy-s4-fill" data-w="${p}%"></div></div>
              <span class="wy-s4-pct">${p}%</span>
            </div>
          `
        })
        .join('')

      ;[barsWrap, peakWrap, desc].forEach((el) => el.classList.remove('is-in'))

      later(() => {
        barsWrap.classList.add('is-in')
        const fills = Array.from(barsEl.querySelectorAll('.wy-s4-fill'))
        fills.forEach((f, i) => later(() => { f.style.width = f.dataset.w }, 100 + i * 130))
      }, 150)

      later(() => {
        const topRow = barsEl.querySelector('.wy-s4-row.is-top')
        if (topRow) topRow.classList.add('is-highlighted')
        peakWrap.classList.add('is-in')
      }, 1050)

      later(() => desc.classList.add('is-in'), 1750)
      return
    }

    if (slideIdx === 5) {
      const hero = overlay.querySelector('#wyS5Hero')
      const numEl = overlay.querySelector('#wyS5Num')
      const grid = overlay.querySelector('#wyS5Grid')

      const storms = Array.isArray(wrappedData.storms) ? wrappedData.storms : []
      grid.innerHTML = storms
        .map((item) => `
          <div class="wy-s5-card" data-checked="${item.checked ? '1' : '0'}">
            <div class="wy-s5-meta">
              <div class="wy-s5-top">
                <span class="wy-s5-date">${item.date}</span>
                <span class="wy-s5-mult">${item.multiplier}</span>
              </div>
              <span class="wy-s5-time">${item.time}</span>
            </div>
            <span class="wy-s5-check"></span>
          </div>
        `)
        .join('')

      hero.classList.remove('is-in')
      numEl.textContent = '0'

      const cardsGrid = Array.from(grid.querySelectorAll('.wy-s5-card'))
      const showStep = 70
      const tickStart = 900 + cardsGrid.length * showStep + 350

      later(() => {
        hero.classList.add('is-in')
        countAnim(numEl, wrappedData.stormCheckedCount, 650)
      }, 150)

      later(() => {
        cardsGrid.forEach((c, i) => later(() => c.classList.add('is-shown'), i * showStep))
      }, 900)

      later(() => {
        cardsGrid.forEach((c, i) => {
          later(() => {
            c.classList.add(c.dataset.checked === '1' ? 'is-ticked' : 'is-unticked')
          }, i * 95)
        })
      }, tickStart)
      return
    }

    if (slideIdx === 6) {
      const fw = overlay.querySelector('#wyS6Fireworks')
      const top10View = overlay.querySelector('#wyS6Top10View')
      const chart = overlay.querySelector('#wyS6Chart')
      const callout = overlay.querySelector('#wyS6Callout')
      const topWord = overlay.querySelector('#wyS6TopWord')
      const outside = overlay.querySelector('#wyS6Outside')
      const pctEl = overlay.querySelector('#wyS6Pct')
      const pctDesc = overlay.querySelector('#wyS6PctDesc')

      fw.innerHTML = ''
      const launchFw = () => {
        const bursts = [
          { x: '18%', y: '24%', delay: 0 },
          { x: '82%', y: '22%', delay: 200 },
          { x: '50%', y: '18%', delay: 400 },
        ]
        const colors = ['#283365', '#495b9e', '#7c8ec9', '#192247']
        bursts.forEach((b, bIdx) => {
          later(() => {
            for (let i = 0; i < 12; i++) {
              const angle = (360 / 12) * i
              const rad = (angle * Math.PI) / 180
              const dist = 42 + (i % 2) * 16
              const dx = Math.cos(rad) * dist
              const dy = Math.sin(rad) * dist
              const dot = document.createElement('span')
              dot.className = 'wy-s6-burst'
              dot.style.left = b.x
              dot.style.top = b.y
              dot.style.background = colors[(i + bIdx) % colors.length]
              fw.appendChild(dot)
              dot.animate(
                [
                  { opacity: 1, transform: 'translate(0,0) scale(0.6)' },
                  { opacity: 1, transform: `translate(${dx * 0.65}px,${dy * 0.65}px) scale(1.1)`, offset: 0.55 },
                  { opacity: 0, transform: `translate(${dx}px,${dy + 10}px) scale(0.2)` },
                ],
                { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
              )
            }
          }, b.delay)
        })
      }

      const isTop10 =
        typeof wrappedData.rank === 'number' &&
        wrappedData.rank >= 1 &&
        wrappedData.rank <= 10

      if (!isTop10) {
        top10View.style.display = 'none'
        outside.classList.add('is-visible')
        outside.classList.remove('is-in')
        pctEl.textContent = '0%'
        pctDesc.innerHTML =
          `Bạn đang nằm trong nhóm <strong>${wrappedData.percentileTop}%</strong> Cổ Đông tích cực của Đại hội Cổ đông.`
        later(() => {
          outside.classList.add('is-in')
          countAnim(pctEl, wrappedData.percentileTop, 800, (v) => `${v}%`)
          later(launchFw, 420)
        }, 140)
        return
      }

      outside.classList.remove('is-in', 'is-visible')
      top10View.style.display = 'flex'
      callout.classList.remove('is-in')
      chart.classList.remove('is-visible')
      topWord.textContent = `TOP ${wrappedData.rank}`

      const order = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
      chart.innerHTML = order
        .map((r, i) => `
          <div class="wy-s6-col" data-rank="${r}">
            <div class="wy-s6-medal"><span class="wy-s6-ribbon"></span><span class="wy-s6-badge">${r}</span></div>
            <div class="wy-s6-bar" style="--bar-h:${22 + i * 7.5}%"></div>
            <span class="wy-s6-num">#${r}</span>
          </div>
        `)
        .join('')

      const cols = Array.from(chart.querySelectorAll('.wy-s6-col'))
      later(() => {
        chart.classList.add('is-visible')
        cols.forEach((c, i) => later(() => c.classList.add('is-shown'), i * 70))
      }, 140)

      const hopStart = 140 + cols.length * 70 + 420
      cols.forEach((c, i) => {
        later(() => {
          c.classList.add('is-bouncing')
          later(() => c.classList.remove('is-bouncing'), 450)
        }, hopStart + i * 65)
      })

      const climbStart = hopStart + cols.length * 65 + 240
      const targetIdx = cols.findIndex((c) => Number(c.dataset.rank) === wrappedData.rank)
      for (let i = 0; i <= targetIdx; i++) {
        later(() => {
          const c = cols[i]
          if (i < targetIdx) {
            c.classList.add('is-swept')
          } else {
            c.classList.remove('is-swept')
            c.classList.add('is-final-top')
            const m = c.querySelector('.wy-s6-medal')
            if (m) m.classList.add('is-worn')
          }
        }, climbStart + i * 130)
      }

      const calloutStart = climbStart + (targetIdx + 1) * 130 + 380
      later(() => callout.classList.add('is-in'), calloutStart)
      later(launchFw, calloutStart + 280)
      return
    }

    if (slideIdx === 7) {
      const hero = overlay.querySelector('#wyS7Hero')
      const durationEl = overlay.querySelector('#wyS7Duration')
      const explain = overlay.querySelector('#wyS7Explain')

      explain.innerHTML =
        `là số thời gian bạn đã đầu tư vào <strong>Mason Nguyễn</strong> ở các hạng mục tại <strong>Weyoung 2026</strong>.`

      hero.classList.remove('is-in')
      explain.classList.remove('is-in')
      durationEl.textContent = formatDurationParts(0).label

      later(() => {
        hero.classList.add('is-in')
        countAnim(
          durationEl,
          wrappedData.totalMinutes,
          900,
          (mins) => formatDurationParts(mins).label
        )
      }, 150)
      later(() => explain.classList.add('is-in'), 1150)
      return
    }

    if (slideIdx === 8) {
      const l1 = overlay.querySelector('#wyS8Line1')
      const l2 = overlay.querySelector('#wyS8Line2')
      const fin = overlay.querySelector('#wyS8Final')
      ;[l1, l2, fin].forEach((el) => el.classList.remove('is-active', 'is-out'))

      const queue = []
      if (wrappedData.voted15to19Dec19) queue.push(l1)
      if (wrappedData.voted21to24Dec19) queue.push(l2)
      queue.push(fin)

      const holdMs = 2300
      const gapMs = 600
      let cursor = 180

      queue.forEach((el, i) => {
        const isLast = i === queue.length - 1
        later(() => el.classList.add('is-active'), cursor)
        if (!isLast) {
          later(() => {
            el.classList.remove('is-active')
            el.classList.add('is-out')
          }, cursor + holdMs)
          cursor += holdMs + gapMs
        }
      })
      return
    }

    if (slideIdx === 9) {
      const rec = overlay.querySelector('#wyS9Recorded')
      const role = overlay.querySelector('#wyS9Role')
      const nameEl = overlay.querySelector('#wyS9Name')
      const card = overlay.querySelector('#wyS9Card')
      const cTop = overlay.querySelector('#wyS9CellTop')
      const cHours = overlay.querySelector('#wyS9CellHours')
      const cVotes = overlay.querySelector('#wyS9CellVotes')
      const team = overlay.querySelector('#wyS9Team')
      const stamp = overlay.querySelector('#wyS9Stamp')

      const vTop = overlay.querySelector('#wyS9ValTop')
      const vHours = overlay.querySelector('#wyS9ValHours')
      const vVotes = overlay.querySelector('#wyS9ValVotes')

      nameEl.textContent = wrappedData.highlightName || 'Cổ Đông'
      overlay.querySelector('#wyS9ValTeam').textContent = wrappedData.teamName || 'Đại hội Cổ Đông'

      const isTop10 =
        typeof wrappedData.rank === 'number' &&
        wrappedData.rank >= 1 &&
        wrappedData.rank <= 10

      vTop.textContent = isTop10 ? `TOP ${wrappedData.rank}` : `${wrappedData.percentileTop}%`
      vHours.textContent = formatDurationParts(0).compactLabel
      vVotes.textContent = '0'

      ;[rec, role, nameEl, card, cTop, cHours, cVotes, team].forEach((el) => el.classList.remove('is-in'))
      stamp.classList.remove('is-stamped')

      later(() => rec.classList.add('is-in'), 140)
      later(() => role.classList.add('is-in'), 400)
      later(() => nameEl.classList.add('is-in'), 660)
      later(() => card.classList.add('is-in'), 960)
      later(() => cTop.classList.add('is-in'), 1200)
      later(() => {
        cHours.classList.add('is-in')
        countAnim(
          vHours,
          wrappedData.totalMinutes,
          750,
          (mins) => formatDurationParts(mins).compactLabel
        )
      }, 1440)
      later(() => {
        cVotes.classList.add('is-in')
        countAnim(vVotes, wrappedData.totalVotes, 800, (v) => fmt(v))
      }, 1680)
      later(() => team.classList.add('is-in'), 2060)
      later(() => stamp.classList.add('is-stamped'), 2580)
    }
  }

  function layoutStack(dragDx = 0) {
    visibleSlides.forEach((slideIdx, pos) => {
      const card = allCards[slideIdx]
      card.classList.remove('is-top')
      const rel = pos - currentPos

      if (rel < 0) {
        card.style.zIndex = String(1 + pos)
        card.style.opacity = '0'
        card.style.pointerEvents = 'none'
        card.style.transform = 'translate3d(-118%, 8px, 0) rotate(-10deg) scale(0.94)'
      } else if (rel === 0) {
        card.classList.add('is-top')
        card.style.zIndex = String(30)
        card.style.opacity = '1'
        card.style.pointerEvents = 'auto'
        const rot = dragDx * 0.035
        const lift = Math.abs(dragDx) * -0.04
        card.style.transform = `translate3d(${dragDx}px, ${lift}px, 0) rotate(${rot}deg) scale(1)`
      } else {
        const depth = Math.min(rel, 3)
        const scale = 1 - depth * 0.045
        const translateY = depth * 12
        const opacity = Math.max(0, 1 - depth * 0.2)
        const pull = rel === 1 && dragDx < 0 ? Math.min(1, Math.abs(dragDx) / 220) : 0
        const activeScale = scale + pull * 0.045
        const activeY = translateY - pull * 12
        const activeOpacity = Math.min(1, opacity + pull * 0.2)

        card.style.zIndex = String(30 - rel)
        card.style.opacity = rel > 3 ? '0' : String(activeOpacity)
        card.style.pointerEvents = 'none'
        card.style.transform = `translate3d(0, ${activeY}px, 0) scale(${activeScale})`
      }
    })

    const activeSlide = visibleSlides[currentPos]
    const activeTheme = allCards[activeSlide]?.dataset.theme || 'dark'
    overlay.setAttribute('data-theme', activeTheme)

    stepListEl.querySelectorAll('.wy-step-seg').forEach((seg, i) => {
      seg.classList.toggle('is-active', i === currentPos)
      seg.classList.toggle('is-done', i < currentPos)
    })
    prevBtn.disabled = currentPos === 0
    nextBtn.disabled = currentPos === visibleSlides.length - 1
  }

  function setActivePos(pos) {
    currentPos = Math.max(0, Math.min(visibleSlides.length - 1, pos))
    layoutStack(0)
    playCardAnimation(visibleSlides[currentPos])
  }

  function close() {
    clearTimers()
    overlay.classList.remove('is-open')
  }

  async function openForMember(userOrId) {
    const userObj = typeof userOrId === 'object' && userOrId !== null
      ? userOrId
      : { id: userOrId }
    currentUser = userObj
    syncMemberDownloadButton()

    const lookupKey = userObj?.id || userObj?.email
    if (!lookupKey) return

    try {
      wrappedData = await fetchMemberWrappedData(lookupKey)
      rebuildSteps()
      overlay.classList.add('is-open')
      setActivePos(0)
    } catch (err) {
      console.error('Lỗi tải dữ liệu Wrapped 2026 từ Supabase:', err)
    }
  }

  prevBtn.addEventListener('click', () => setActivePos(currentPos - 1))
  nextBtn.addEventListener('click', () => setActivePos(currentPos + 1))
  replayBtn.addEventListener('click', () => playCardAnimation(visibleSlides[currentPos]))
  downloadBtn.addEventListener('click', downloadCurrentCardPng)
  closeBtn.addEventListener('click', close)

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  window.addEventListener('keydown', (e) => {
    if (!overlay.classList.contains('is-open')) return
    if (e.key === 'ArrowRight') setActivePos(currentPos + 1)
    if (e.key === 'ArrowLeft') setActivePos(currentPos - 1)
    if (e.key === 'Escape') close()
  })

  let pointerDown = false
  let startX = 0
  let currentDx = 0

  function onStart(clientX) {
    pointerDown = true
    startX = clientX
    currentDx = 0
    deck.classList.add('is-dragging')
  }

  function onMove(clientX) {
    if (!pointerDown) return
    currentDx = clientX - startX
    if (currentPos === 0 && currentDx > 0) currentDx *= 0.28
    if (currentPos === visibleSlides.length - 1 && currentDx < 0) currentDx *= 0.28
    layoutStack(currentDx)
  }

  function onEnd() {
    if (!pointerDown) return
    pointerDown = false
    deck.classList.remove('is-dragging')

    const threshold = 64
    if (currentDx < -threshold && currentPos < visibleSlides.length - 1) {
      setActivePos(currentPos + 1)
    } else if (currentDx > threshold && currentPos > 0) {
      setActivePos(currentPos - 1)
    } else {
      layoutStack(0)
    }
    currentDx = 0
  }

  deck.addEventListener('touchstart', (e) => onStart(e.touches[0].clientX), { passive: true })
  deck.addEventListener('touchmove', (e) => onMove(e.touches[0].clientX), { passive: true })
  deck.addEventListener('touchend', onEnd, { passive: true })

  deck.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('button, select')) return
    onStart(e.clientX)
  })
  window.addEventListener('mousemove', (e) => {
    if (pointerDown) onMove(e.clientX)
  })
  window.addEventListener('mouseup', onEnd)

  controller = { openForMember, close, setActivePos }
  return controller
}

let activeUserKey = null

export function mountWrappedOverlay(user) {
  const key = user?.id || user?.email
  if (!key || activeUserKey === key) return
  activeUserKey = key

  const deckCtrl = getWrappedController()
  deckCtrl.openForMember(user)
}