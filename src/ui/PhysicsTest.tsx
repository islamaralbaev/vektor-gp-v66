/**
 * Settings → "Fizika sinovi": runs the acceleration / top speed / braking / cornering tests of the vehicle model on
 * the proving ground (default car) and prints the results, or starts a Practice drive on the proving ground.
 */
import { useState } from 'react';
import { useT } from '../i18n/useT';
import { useGame } from '../game/store';
import { BASE_CAR } from '../data/carSpec';
import { TEST_TRACK_ID } from '../physics/testTrack';
import type { PhysicsTestResult } from '../physics/physicsTests';

export function PhysicsTest() {
  const t = useT();
  const startSession = useGame((s) => s.startSession);
  const setScreen = useGame((s) => s.setScreen);
  const [res, setRes] = useState<PhysicsTestResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    // the tests take about a second; let the button repaint first
    setTimeout(() => {
      void import('../physics/physicsTests').then(({ runPhysicsTests }) => {
        const r = runPhysicsTests(BASE_CAR);
        r.forEach((x) => console.log(`[fizika] ${x.pass ? 'OK  ' : 'FAIL'} ${x.label}: ${x.value.toFixed(2)} ${x.unit} (maqsad ${x.target} ± ${x.tolerance})`));
        setRes(r);
        setBusy(false);
      });
    }, 30);
  };
  return (
    <div className="physics-test">
      <div className="row"><span>{t('set.physicsTest')}</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn small" onClick={run} disabled={busy}>{busy ? '…' : t('set.physicsRun')}</button>
          <button className="btn small ghost" onClick={() => { setScreen('menu'); startSession('practice', TEST_TRACK_ID); }}>{t('set.provingDrive')}</button>
        </span>
      </div>
      <p className="hint">{t('set.physicsHint')}</p>
      {res && (
        <table className="physics-results num">
          <tbody>
            {res.map((r) => (
              <tr key={r.key} className={r.pass ? 'ok' : 'bad'}>
                <td>{r.pass ? '✓' : '✗'}</td><td>{r.label}</td><td>{r.value.toFixed(2)} {r.unit}</td><td>{r.target} ± {r.tolerance}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
