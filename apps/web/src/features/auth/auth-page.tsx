import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, type FieldPath, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { ErrorCode } from '@/api/generated/model';
import { login, register, signInWithGoogle } from '@/api/generated/endpoints/auth/auth';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import loginBackground from '@/assets/login-background.jpg';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  loginSchema,
  registerSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from '@/features/auth/auth.schema';
import { GoogleSignInButton } from '@/features/auth/google-sign-in-button';
import { safeReturnTo } from '@/features/auth/return-to';
import { signIn, useSession } from '@/features/auth/session';
import { cn } from '@/lib/cn';

const fieldClass = 'h-11';
const submitClass =
  'h-11 w-full font-display text-sm uppercase tracking-[0.7px] text-primary-foreground';
const tabClass = 'font-display';

function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-required">
      {' '}
      *
    </span>
  );
}

function Divider() {
  const { t } = useTranslation(['account', 'common']);

  return (
    <div className="flex items-center gap-4 pt-2 pb-2" aria-hidden="true">
      <div className="h-px flex-1 bg-border" />
      <span className="text-[11px] font-semibold tracking-[0.55px] text-muted-foreground uppercase">
        {t('or')}
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

function verifyEmailPath(email: string, returnTo: string | null): string {
  let path = `/verify-email?email=${encodeURIComponent(email)}`;
  if (returnTo) path += `&returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
  return path;
}

function applyFieldErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown) {
  const fields = toFieldErrors(error);
  for (const [name, message] of Object.entries(fields)) {
    form.setError(name as FieldPath<T>, { message });
  }
}

export function AuthPage() {
  const { t } = useTranslation(['account', 'common']);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { status } = useSession();
  const returnTo = searchParams.get('returnTo');
  const isRegister = useMatch('/register') !== null;

  if (status === 'authenticated') {
    return <Navigate replace to={safeReturnTo(returnTo)} />;
  }

  return (
    <section className="relative flex-1 bg-deep">
      <img
        src={loginBackground}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 size-full object-cover"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-deep/95 via-background/75 to-deep/40"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-deep/90 via-transparent to-deep/60"
      />
      <Container className={cn(headerOffset, 'relative pb-16')}>
        <h1 className="sr-only">{isRegister ? t('Sign up') : t('Sign in')}</h1>
        <Tabs
          value={isRegister ? 'register' : 'login'}
          onValueChange={(value) => navigate(`/${value}${location.search}`, { replace: true })}
          className="mt-14 w-full max-w-[490px] lg:mt-12"
        >
          <TabsList>
            <TabsTrigger value="login" className={tabClass}>
              {t('Sign in')}
            </TabsTrigger>
            <TabsTrigger value="register" className={tabClass}>
              {t('Sign up')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="login" className="p-6 sm:p-8">
            <LoginForm returnTo={returnTo} />
          </TabsContent>
          <TabsContent value="register" className="p-6 sm:p-8">
            <RegisterForm returnTo={returnTo} />
          </TabsContent>
        </Tabs>
      </Container>
    </section>
  );
}

function useGoogleSignIn(remember: () => boolean, returnTo: string | null) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (credential: string) => signInWithGoogle({ credential, remember: remember() }),
    onSuccess: async (response) => {
      await signIn(response);
      navigate(safeReturnTo(returnTo), { replace: true });
    },
    onError: (error) => setError(getErrorMessage(error)),
  });
  return {
    error,
    onCredential: (credential: string) => {
      setError(null);
      mutation.mutate(credential);
    },
  };
}

function LoginForm({ returnTo }: { returnTo: string | null }) {
  const { t } = useTranslation(['account', 'common']);
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', remember: false },
  });
  const google = useGoogleSignIn(() => form.getValues('remember'), returnTo);

  const mutation = useMutation({
    mutationFn: (values: LoginFormValues) => login(values),
    onSuccess: async (response) => {
      await signIn(response);
      navigate(safeReturnTo(returnTo), { replace: true });
    },
    onError: (error, variables) => {
      if (error instanceof ApiError && error.code === ErrorCode.AUTHEMAIL_NOT_VERIFIED) {
        navigate(verifyEmailPath(variables.email, returnTo));
        return;
      }
      if (error instanceof ApiError && error.code === 'VALIDATION') {
        applyFieldErrors(form, error);
        return;
      }
      setFormError(getErrorMessage(error));
    },
  });

  const pending = mutation.isPending;
  const alertMessage = formError ?? google.error;

  return (
    <div className="grid gap-4">
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit((values) => {
            setFormError(null);
            mutation.mutate(values);
          })}
          className="grid gap-4"
          noValidate
        >
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Email
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="member@cts.vn"
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Password')}
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="current-password"
                    placeholder={t('Enter your password')}
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="flex items-center justify-between pt-1 pb-2">
            <FormField
              control={form.control}
              name="remember"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={pending}
                      aria-label={t('Remember me')}
                    />
                  </FormControl>
                  <FormLabel className="font-medium text-muted-foreground">
                    {t('Remember me')}
                  </FormLabel>
                </FormItem>
              )}
            />
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {t('Forgot password?')}
            </Link>
          </div>
          <Button type="submit" disabled={pending} className={submitClass}>
            {pending ? t('Signing in…') : t('Sign in')}
          </Button>
        </form>
      </Form>
      {alertMessage && (
        <Alert variant="error">
          <AlertDescription className="text-error">{alertMessage}</AlertDescription>
        </Alert>
      )}
      <Divider />
      <GoogleSignInButton text="signin_with" onCredential={google.onCredential} />
    </div>
  );
}

function RegisterForm({ returnTo }: { returnTo: string | null }) {
  const { t } = useTranslation(['account', 'common']);
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const google = useGoogleSignIn(() => false, returnTo);
  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const mutation = useMutation({
    mutationFn: ({ fullName, email, password }: RegisterFormValues) =>
      register({ fullName, email, password }),
  });
  const pending = mutation.isPending;
  const alertMessage = formError ?? google.error;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    mutation.mutate(values, {
      onSuccess: (response) => {
        navigate(verifyEmailPath(response.data.email, returnTo), {
          state: { codeSentAt: Date.now() },
        });
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === ErrorCode.USEREMAIL_TAKEN) {
          form.setError('email', { message: getErrorMessage(error) });
          return;
        }
        if (error instanceof ApiError && error.code === 'VALIDATION') {
          applyFieldErrors(form, error);
          return;
        }
        setFormError(getErrorMessage(error));
      },
    });
  });

  return (
    <div className="grid gap-4">
      <Form {...form}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField
            control={form.control}
            name="fullName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Full name')}
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <Input
                    autoComplete="name"
                    placeholder="Nguyen Van A"
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Email
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="member@cts.vn"
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Password')}
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="new-password"
                    placeholder={t('Create a password')}
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                    onChange={(event) => {
                      field.onChange(event);
                      if (form.formState.errors.confirmPassword) {
                        void form.trigger('confirmPassword');
                      }
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Confirm password')}
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="new-password"
                    placeholder={t('Re-enter your password')}
                    aria-required="true"
                    disabled={pending}
                    className={fieldClass}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" disabled={pending} className={cn(submitClass, 'mt-2')}>
            {pending ? t('Creating account…') : t('Create account')}
          </Button>
        </form>
      </Form>
      {alertMessage && (
        <Alert variant="error">
          <AlertDescription className="text-error">{alertMessage}</AlertDescription>
        </Alert>
      )}
      <Divider />
      <GoogleSignInButton text="signup_with" onCredential={google.onCredential} />
    </div>
  );
}
