// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 mutants on Teen Patti)
import { readFileSync, writeFileSync, mkdtempSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const work = mkdtempSync(join(tmpdir(), 'tpt-mut-'));

const MUTANTS = [
  { id: 'M01_A23_FLIP', file: 'tpt-core.js', find: "return a23Rank === 'lowest' ? 1 : 12;", replace: "return a23Rank === 'lowest' ? 12 : 1;", test: 'tools/test-differential.mjs' },
  { id: 'M02_ALLOW_KA2', file: 'tpt-core.js', find: 'if (r0 === 14 && r1 === 3 && r2 === 2) {', replace: 'if ((r0 === 14 && r1 === 3 && r2 === 2) || (r0 === 14 && r1 === 13 && r2 === 2)) {', test: 'tools/test-differential.mjs' },
  { id: 'M03_FLUSH_ORDER_IGNORED', file: 'tpt-core.js', find: 'catRank = flushBeats ? 2 : 3;', replace: 'catRank = 3;', test: 'tools/test-differential.mjs' },
  { id: 'M04_SUITED_235_KILLS', file: 'tpt-core.js', find: 'const is235 = !isFlush && r0 === 5 && r1 === 3 && r2 === 2;', replace: 'const is235 = r0 === 5 && r1 === 3 && r2 === 2;', test: 'tools/test-differential.mjs' },
  { id: 'M05_MUFLIS_NO_REVERSE', file: 'tpt-core.js', find: 'if (r.muflis) {\n      return eB.score - eA.score;\n    }', replace: 'if (r.muflis) {\n      return eA.score - eB.score;\n    }', test: 'tools/test-differential.mjs' },
  { id: 'M06_235_DISABLED', file: 'tpt-core.js', find: 'if (a235 && eB.isTrail) return 1;', replace: 'if (false && a235 && eB.isTrail) return 1;', test: 'tools/test-differential.mjs' },
  { id: 'M07_BLIND_2X_COST', file: 'tpt-core.js', find: 'return p.seen ? st.currentStake * 2 : st.currentStake;', replace: 'return st.currentStake * 2;', test: 'tools/test-properties.mjs' },
  { id: 'M08_SIDESHOW_TIE_WRONG', file: 'tpt-core.js', find: 'const loser = cmp > 0 ? req.target : req.from;', replace: 'const loser = cmp >= 0 ? req.target : req.from;', test: 'tools/test-properties.mjs' },
  { id: 'M09_VISION_LEAK_BLIND', file: 'tpt-core.js', find: ': (p.seat === viewerSeat && p.seen);', replace: ': (p.seat === viewerSeat);', test: 'tools/test-properties.mjs' },
  { id: 'M10_SPEC_LEAK_CARDS', file: 'p2p-net.js', find: 'clone.cards = [];', replace: 'clone.cards = cardsArr.slice();', test: 'tools/test-crypto-p2p.mjs' },
  { id: 'M11_SPEC_LEAK_SIDESHOW', file: 'p2p-net.js', find: '        ? msg.state.sideshowHistory.map(h => ({ from: h.from, target: h.target, loser: h.loser, declined: Boolean(h.declined) }))', replace: '        ? msg.state.sideshowHistory.slice()', test: 'tools/test-crypto-p2p.mjs' },
  { id: 'M12_SRA_TAMPER_PASS', file: 'mental-poker.js', find: 'if (expectedSet[k] !== actualSet[k]) {', replace: 'if (false) {', test: 'tools/test-crypto-p2p.mjs' }
];

try {
  cpSync(root, work, { recursive: true, filter: p => !p.includes('.git') && !p.includes('node_modules') });
  let killed = 0;
  const survived = [];
  for (const m of MUTANTS) {
    const fPath = join(work, m.file);
    const orig = readFileSync(fPath, 'utf8').replaceAll('\r\n', '\n');
    if (!orig.includes(m.find)) {
      survived.push(`${m.id} (pattern not found)`);
      continue;
    }
    writeFileSync(fPath, orig.replace(m.find, m.replace), 'utf8');
    try {
      execFileSync(process.execPath, [m.test], { cwd: work, stdio: 'pipe', timeout: 25000 });
      survived.push(m.id);
    } catch {
      killed++;
    } finally {
      writeFileSync(fPath, orig, 'utf8');
    }
  }
  if (survived.length > 0) {
    console.error(`FAIL test-mutation: ${killed}/${MUTANTS.length} killed. Survived: ${survived.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(`PASS test-mutation: ${killed}/${MUTANTS.length} (100%) mutants KILLED`);
  }
} finally {
  try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
}
