import { useEffect } from 'react';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { MODEL_CREDIT, TRACK_MODEL_CREDIT, SC_MODEL_CREDIT, LIBRARIES, PHYSICS_CREDITS } from '../data/credits';

/** Attribution for the CC BY 4.0 car model and the open-source libraries. */
export function Credits() {
  const t = useT();
  const setScreen = useGame((s) => s.setScreen);
  const lang = useGame((s) => s.settings.lang);
  const privacyTitle = lang === 'uz' ? 'Maxfiylik siyosati' : 'Privacy policy';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setScreen('menu'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setScreen]);
  const m = MODEL_CREDIT;
  return (
    <div className="credits">
      <div className="credits-card">
        <button className="g-back" onClick={() => setScreen('menu')}>‹ {t('cr.back')}</button>
        <h1>{t('cr.title')}</h1>
        <section>
          <h2>{t('cr.game')}</h2>
          <p>{t('cr.gameText')}</p>
        </section>
        <section>
          <h2>{t('cr.model')}</h2>
          <p className="credit-line">
            “<a href={m.source} target="_blank" rel="noreferrer">{m.title}</a>” — {t('cr.by').toLowerCase()}{' '}
            <a href={m.authorUrl} target="_blank" rel="noreferrer">{m.author}</a>,{' '}
            <a href={m.licenseUrl} target="_blank" rel="noreferrer">{m.license}</a>
          </p>
          <dl>
            <dt>{t('cr.by')}</dt><dd><a href={m.authorUrl} target="_blank" rel="noreferrer">{m.author}</a> (Sketchfab)</dd>
            <dt>{t('cr.license')}</dt><dd><a href={m.licenseUrl} target="_blank" rel="noreferrer">Creative Commons Attribution 4.0 International</a></dd>
            <dt>{t('cr.source')}</dt><dd><a href={m.source} target="_blank" rel="noreferrer">sketchfab.com</a></dd>
            <dt>{t('cr.changes')}</dt><dd>{t('cr.changesText')}</dd>
          </dl>
          <p className="muted">{t('cr.brand')}</p>
        </section>
        <section>
          <h2>{t('cr.trackModel')}</h2>
          <p className="credit-line">
            “<a href={TRACK_MODEL_CREDIT.source} target="_blank" rel="noreferrer">{TRACK_MODEL_CREDIT.title}</a>” — {t('cr.by').toLowerCase()}{' '}
            <a href={TRACK_MODEL_CREDIT.authorUrl} target="_blank" rel="noreferrer">{TRACK_MODEL_CREDIT.author}</a> (Sketchfab),{' '}
            <a href={TRACK_MODEL_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{TRACK_MODEL_CREDIT.license}</a>
          </p>
          <dl>
            <dt>{t('cr.changes')}</dt><dd>{t('cr.trackChanges')}</dd>
          </dl>
        </section>
        <section>
          <h2>{t('cr.scModel')}</h2>
          <p className="credit-line">
            “{SC_MODEL_CREDIT.title}” — {t('cr.by').toLowerCase()} {SC_MODEL_CREDIT.author} (<a href={SC_MODEL_CREDIT.source} target="_blank" rel="noreferrer">Sketchfab</a>),{' '}
            <a href={SC_MODEL_CREDIT.licenseUrl} target="_blank" rel="noreferrer">{SC_MODEL_CREDIT.license}</a>
          </p>
          <dl>
            <dt>{t('cr.changes')}</dt><dd>{t('cr.scChanges')}</dd>
          </dl>
          <p className="muted">{t('cr.scSound')}</p>
        </section>
        <section>
          <h2>{t('cr.trackData')}</h2>
          <p className="credit-line">Alp Halqasi — Track centre line and widths: <a href="https://github.com/TUMFTM/racetrack-database" target="_blank" rel="noreferrer">TUM racetrack-database</a> (<a href="https://www.gnu.org/licenses/lgpl-3.0.html" target="_blank" rel="noreferrer">LGPL-3.0</a>)</p>
          <p className="muted">{t('cr.trackDataNote')}</p>
        </section>
        <section>
          <h2>Fizika v2 — hammualliflar va manbalar</h2>
          {PHYSICS_CREDITS.map((c) => (
            <p className="credit-line" key={c.name}>
              <a href={c.url} target="_blank" rel="noreferrer">{c.name}</a> — {c.author} ({c.license}): {c.use}
            </p>
          ))}
        </section>
        <section>
          <details>
            <summary>{privacyTitle}</summary>
            <iframe title={privacyTitle} src="./privacy.html" loading="lazy" className="credits-privacy" />
          </details>
        </section>
        <section>
          <h2>{t('cr.libs')}</h2>
          <ul>
            <li><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> — Chorsu V2 (ODbL 1.0)</li>
            {LIBRARIES.map((l) => <li key={l.name}><a href={l.url} target="_blank" rel="noreferrer">{l.name}</a> — {l.license}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
