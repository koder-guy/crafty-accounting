import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ArrowLeft, Briefcase, Sparkles, Upload } from 'lucide-react';
import { APP_NAME, type BusinessResponse } from '@crafty/shared';
import { BusinessDetailsForm } from '../components/BusinessDetailsForm';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Alert, Button, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useCanEdit, useCategories, useLoadSampleData, useLogout, useMe, useTaxYears } from '../lib/queries';

function Badge() {
  return (
    <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 shadow-lg shadow-indigo-900/40">
      <Briefcase className="size-6 text-white" aria-hidden />
    </div>
  );
}

/** One of the two ways to start. */
function Choice({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action: ReactNode }) {
  return (
    <div className="card flex flex-col p-6">
      <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-accent-bg text-accent-soft">{icon}</div>
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      <div className="mt-2 flex-1 text-sm text-muted">{children}</div>
      <div className="mt-6">{action}</div>
    </div>
  );
}

/**
 * Shown instead of the app until the business details are saved (the server refuses other changes until then).
 * With no books yet, editors first choose between the sample data's made-up business and setting up their own;
 * with books (from before the app kept business details) they go straight to the form. Either way they can
 * restore a backup that has the details instead.
 */
export function SetUpBusiness({ business }: { business: BusinessResponse }) {
  const canEdit = useCanEdit();
  const { data: me } = useMe();
  const logout = useLogout();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: categories } = useCategories();
  const { data: years, error: yearsError } = useTaxYears();
  const load = useLoadSampleData();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [enteringDetails, setEnteringDetails] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // If the tax years can't be loaded, take it that there are some: restoring then asks first.
  const hasBooks = !years || years.taxYears.length > 0;
  const choosing = !hasBooks && !enteringDetails;
  const customCount = categories?.filter((c) => c.isCustom).length ?? 0;

  // Moving between the choice and the form starts at the top, and screen readers hear the new heading.
  const wasChoosing = useRef(choosing);
  useEffect(() => {
    if (wasChoosing.current === choosing) return;
    wasChoosing.current = choosing;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [choosing]);

  const restore = async (chosen: File) => {
    const form = new FormData();
    form.append('file', chosen, chosen.name);
    await api.post('/restore', form);
    setFile(null);
    await qc.invalidateQueries();
  };

  const restoreNow = async (chosen: File) => {
    setRestoreError(null);
    setRestoring(true);
    try {
      await restore(chosen);
    } catch (err) {
      setRestoreError((err as Error).message);
    } finally {
      setRestoring(false);
    }
  };

  const signOut = (
    <Button type="button" variant="ghost" onClick={() => logout.mutate()}>
      Sign out
    </Button>
  );

  if (!canEdit) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card w-full max-w-sm p-8 text-center">
          <div className="mb-4 flex justify-center">
            <Badge />
          </div>
          <h1 className="text-xl font-bold text-white">Not set up yet</h1>
          <p className="mt-2 text-sm text-muted">
            {APP_NAME} needs the business details before it can be used. Ask an editor to sign in and fill them in.
          </p>
          <div className="mt-6">{signOut}</div>
        </div>
      </div>
    );
  }

  if (!years && !yearsError) return <Spinner />;

  return (
    <div className={`min-h-screen px-4 py-10 ${choosing ? 'flex flex-col justify-center' : ''}`}>
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex items-center gap-4">
          <Badge />
          <div>
            <h1 ref={heading} tabIndex={-1} className="text-xl font-bold text-white outline-none">
              {choosing ? `Welcome to ${APP_NAME}${me?.user ? `, ${me.user.name}` : ''}` : 'Set up your business'}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {choosing ? (
                'How would you like to start?'
              ) : (
                <>
                  {hasBooks && 'Your books are safe: the app now keeps your business details too, so add them before carrying on. '}
                  Only the fields not marked optional are needed now; the rest can be added later in Settings → Business Details.
                </>
              )}
            </p>
          </div>
        </div>

        {choosing && (
          <div className="grid gap-4 md:grid-cols-2">
            <Choice
              icon={<Sparkles className="size-6" aria-hidden />}
              title="Explore with sample data"
              action={
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  busy={load.isPending}
                  onClick={() => {
                    // Clearing the sample data leaves the address at its settings page; start from the dashboard.
                    void navigate('/', { replace: true });
                    load.mutate();
                  }}
                >
                  {load.isPending ? 'Loading sample data…' : 'Load sample data'}
                </Button>
              }
            >
              Look around a made-up craft business with five years of books, and try anything you like. When you’re ready for your own books, clear it and
              you’ll come back here.
              {customCount > 0 && (
                <span className="mt-2 block text-out-soft">
                  Your {customCount === 1 ? 'custom category' : `${customCount} custom categories`} will be deleted and replaced by the sample ones.
                </span>
              )}
              {load.error && (
                <div className="mt-3">
                  <Alert>{load.error.message}</Alert>
                </div>
              )}
            </Choice>
            <Choice
              icon={<Briefcase className="size-6" aria-hidden />}
              title="Set up my business"
              action={
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  disabled={load.isPending}
                  onClick={() => {
                    void navigate('/', { replace: true });
                    setEnteringDetails(true);
                  }}
                >
                  Enter my details
                </Button>
              }
            >
              Start with empty books of your own. All you need now is your name, what the business does and its postcode.
            </Choice>
          </div>
        )}

        {/* Kept while choosing, so going back doesn't lose what was typed. */}
        <div className={choosing ? 'hidden' : 'space-y-6'}>
          {!hasBooks && (
            <Button type="button" variant="ghost" className="-ml-3.5" onClick={() => setEnteringDetails(false)}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Button>
          )}
          <div className="card">
            <BusinessDetailsForm business={business} submitLabel="Save and continue" extraActions={signOut} />
          </div>
        </div>

        {(choosing || hasBooks) && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted">
            <span>Moving from another install?</span>
            <Button type="button" variant="ghost" busy={restoring} disabled={load.isPending} onClick={() => fileInput.current?.click()}>
              {!restoring && <Upload className="size-4" aria-hidden />}
              Restore a backup…
            </Button>
            {choosing && signOut}
          </div>
        )}
        {restoreError && <Alert>{restoreError}</Alert>}
        <input
          ref={fileInput}
          type="file"
          accept=".zip,.sql"
          className="hidden"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            // Restoring replaces the books, so ask first if there are any.
            if (hasBooks) setFile(chosen);
            else void restoreNow(chosen);
          }}
        />
      </div>

      <ConfirmDialog
        open={file !== null}
        title="Replace all data with this backup?"
        confirmLabel="Restore backup"
        requireText="RESTORE"
        onClose={() => setFile(null)}
        onConfirm={() => restore(file!)}
      >
        <p>
          Everything currently in the app will be replaced by <strong className="break-words text-ink">{file?.name}</strong>.
        </p>
      </ConfirmDialog>
    </div>
  );
}
