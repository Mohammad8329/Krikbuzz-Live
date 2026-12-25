import { type FormEvent, useState } from 'react';
import {
  PREDICTION_BUCKETS,
  type ErrorResponse,
  type PredictionBucket,
  type PredictionResponse,
} from '@krikbuzz/shared';

interface PredictTabProps {
  matchId: string;
  token: string | null;
  nextOpenOver: { innings: 1 | 2; over: number } | null;
  onRequestAuth: () => void;
}

export function PredictTab({ matchId, token, nextOpenOver, onRequestAuth }: PredictTabProps) {
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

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
        <span className="muted-small">Exact 10 · Adjacent 3</span>
      </div>

      {!token ? (
        <div className="gate-box">
          <p className="muted">Sign in to lock in over predictions and climb the leaderboard.</p>
          <button type="button" className="btn-primary" onClick={onRequestAuth}>
            Sign in to predict
          </button>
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
    </section>
  );
}
