import { type FormEvent, useEffect, useState } from 'react';
import {
  PREDICTION_BUCKETS,
  type ErrorResponse,
  type PredictionBucket,
  type PredictionRecord,
  type PredictionResponse,
  type UserRole,
} from '@krikbuzz/shared';

interface PredictTabProps {
  matchId: string;
  token: string | null;
  userRole?: UserRole;
  nextOpenOver: { innings: 1 | 2; over: number } | null;
  onRequestAuth: () => void;
  onPredictionLocked?: (prediction: PredictionRecord) => void;
}

export function PredictTab({
  matchId,
  token,
  userRole,
  nextOpenOver,
  onRequestAuth,
  onPredictionLocked,
}: PredictTabProps) {
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    setStatus(null);
  }, [nextOpenOver?.innings, nextOpenOver?.over]);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setGuideOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guideOpen]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !nextOpenOver) return;
    setStatus(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          innings: nextOpenOver.innings,
          over: nextOpenOver.over,
          bucket,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setStatus({ kind: 'error', text: errBody.error || `HTTP ${res.status}` });
        return;
      }
      const body = (await res.json()) as PredictionResponse;
      onPredictionLocked?.(body.prediction);
      setStatus({
        kind: 'ok',
        text: `Locked in "${body.prediction.bucket}" for Innings ${body.prediction.innings}, Over ${body.prediction.over}.`,
      });
    } catch {
      setStatus({ kind: 'error', text: 'Network error while saving prediction.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="panel-predict" role="tabpanel" aria-labelledby="tab-predict" className="card">
      <div className="section-head">
        <h2>Predict next over</h2>
        <button
          type="button"
          className="predict-guide-trigger"
          aria-haspopup="dialog"
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen(true)}
        >
          How it works
        </button>
      </div>

      {!token ? (
        <div className="gate-box">
          <p className="muted">Sign in to lock in over predictions and climb the leaderboard.</p>
          <button type="button" className="btn-primary" onClick={onRequestAuth}>
            Sign in to predict
          </button>
        </div>
      ) : userRole === 'admin' ? (
        <div className="gate-box">
          <p className="muted">
            Admin accounts cannot make predictions or appear on the fan leaderboard.
          </p>
        </div>
      ) : !nextOpenOver ? (
        <p className="muted">No more overs left to predict in this cycle.</p>
      ) : (
        <form onSubmit={handleSubmit} className="form">
          <p className="field-summary">
            Open for prediction:{' '}
            <strong>
              Innings {nextOpenOver.innings} · Over {nextOpenOver.over}
            </strong>
          </p>
          <fieldset className="bucket-grid">
            <legend className="sr-only">Runs bucket for over {nextOpenOver.over}</legend>
            {PREDICTION_BUCKETS.map((option) => (
              <label
                key={option}
                className={bucket === option ? 'bucket-option selected' : 'bucket-option'}
              >
                <input
                  type="radio"
                  name="bucket"
                  value={option}
                  checked={bucket === option}
                  onChange={() => setBucket(option)}
                />
                <span>{option} runs</span>
              </label>
            ))}
          </fieldset>

          {status && (
            <p
              className={status.kind === 'error' ? 'error' : 'success'}
              role={status.kind === 'error' ? 'alert' : 'status'}
            >
              {status.text}
            </p>
          )}

          <button type="submit" className="btn-primary btn-block" disabled={submitting}>
            {submitting ? 'Submitting…' : `Lock Over ${nextOpenOver.over} prediction`}
          </button>
        </form>
      )}

      {guideOpen && (
        <div
          className="predict-guide-backdrop"
          role="presentation"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="predict-guide-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="predict-guide-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="predict-guide-handle" aria-hidden="true" />
            <div className="predict-guide-head">
              <h3 id="predict-guide-title">How Over Predictions Work</h3>
              <button
                type="button"
                className="predict-guide-close"
                aria-label="Close prediction guide"
                onClick={() => setGuideOpen(false)}
              >
                ×
              </button>
            </div>
            <ol className="predict-guide-steps">
              <li>
                <strong>Pick a runs range:</strong> Choose <strong>0-5</strong>,{' '}
                <strong>6-10</strong>, or <strong>11+</strong> runs for the next open over
                (includes bat runs + extras).
              </li>
              <li>
                <strong>Lock before the first ball:</strong> Submit your pick before that over
                starts. Only one prediction is allowed per over.
              </li>
              <li>
                <strong>Scoring rules:</strong>
                <ul className="predict-guide-points">
                  <li>
                    <strong>+10 pts</strong> — Exact bucket match
                  </li>
                  <li>
                    <strong>+3 pts</strong> — Adjacent bucket (off by 1, e.g. 6-10 vs 0-5)
                  </li>
                  <li>
                    <strong>0 pts</strong> — Miss (off by 2 buckets)
                  </li>
                </ul>
              </li>
              <li>
                <strong>Live results:</strong> Once the 6th legal ball is bowled (or the innings
                ends), your points are scored automatically and you’ll get a notification on any
                tab.
              </li>
            </ol>
            <button
              type="button"
              className="btn-primary btn-block"
              onClick={() => setGuideOpen(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
