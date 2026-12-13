// Design system demo, dev only (route /dev/ui).
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { InfoIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable, DataTableColumnHeader } from '@/components/data-table';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Label } from '@/components/ui/label';
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordInput } from '@/components/ui/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCountdown } from '@/hooks/use-countdown';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

const demoSchema = z.object({
  email: z.email('Email không hợp lệ'),
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

const swatches: Array<{ name: string; className: string }> = [
  { name: 'background', className: 'bg-background' },
  { name: 'surface', className: 'bg-surface' },
  { name: 'surface-2', className: 'bg-surface-2' },
  { name: 'panel', className: 'bg-panel' },
  { name: 'deep', className: 'bg-deep' },
  { name: 'primary', className: 'bg-primary' },
  { name: 'primary-strong', className: 'bg-primary-strong' },
  { name: 'secondary', className: 'bg-secondary' },
  { name: 'destructive', className: 'bg-destructive' },
  { name: 'error', className: 'bg-error' },
  { name: 'age-p', className: 'bg-age-p' },
  { name: 'age-t13', className: 'bg-age-t13' },
  { name: 'age-t16', className: 'bg-age-t16' },
  { name: 'age-t18', className: 'bg-age-t18' },
  { name: 'seat-vip', className: 'bg-seat-vip' },
  { name: 'seat-couple', className: 'bg-seat-couple' },
  { name: 'success', className: 'bg-success' },
  { name: 'warning', className: 'bg-warning' },
];

type DemoShowtime = {
  id: string;
  movie: string;
  cinema: string;
  screen: string;
  price: number;
  status: 'On sale' | 'Draft' | 'Completed';
};

const demoShowtimes: DemoShowtime[] = [
  {
    id: '1',
    movie: 'Spider-Man: Brand New Day',
    cinema: 'CTS District 1',
    screen: 'Hall 1 (IMAX)',
    price: 165000,
    status: 'On sale',
  },
  {
    id: '2',
    movie: 'Inside Out 2',
    cinema: 'CTS Thu Duc',
    screen: 'Hall 3 (2D)',
    price: 95000,
    status: 'On sale',
  },
  {
    id: '3',
    movie: 'Godzilla x Kong: The New Empire',
    cinema: 'CTS District 7',
    screen: 'Hall 2 (4DX)',
    price: 185000,
    status: 'On sale',
  },
  {
    id: '4',
    movie: 'Exhuma',
    cinema: 'CTS District 1',
    screen: 'Hall 4 (2D)',
    price: 105000,
    status: 'Completed',
  },
  {
    id: '5',
    movie: 'Deadpool & Wolverine',
    cinema: 'CTS Tan Binh',
    screen: 'Hall 1 (IMAX)',
    price: 170000,
    status: 'Draft',
  },
  {
    id: '6',
    movie: 'Despicable Me 4',
    cinema: 'CTS Binh Thanh',
    screen: 'Hall 5 (2D)',
    price: 90000,
    status: 'On sale',
  },
  {
    id: '7',
    movie: 'Dune: Part Two',
    cinema: 'CTS District 1',
    screen: 'Hall 1 (IMAX)',
    price: 180000,
    status: 'Completed',
  },
  {
    id: '8',
    movie: 'Kung Fu Panda 4',
    cinema: 'CTS Thu Duc',
    screen: 'Hall 2 (2D)',
    price: 85000,
    status: 'On sale',
  },
];

const showtimeColumns: ColumnDef<DemoShowtime>[] = [
  {
    accessorKey: 'movie',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Movie" />,
  },
  {
    accessorKey: 'cinema',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Cinema" />,
  },
  {
    accessorKey: 'screen',
    header: 'Screen',
  },
  {
    accessorKey: 'price',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Price" />,
    cell: ({ row }) => formatCurrency(row.original.price),
  },
  {
    accessorKey: 'status',
    header: 'Status',
  },
];

type TableDemoState = 'loaded' | 'loading' | 'empty' | 'error';

const demoTableError = new ApiError(0, 'NETWORK_ERROR', 'Network request failed');

function DemoDataTable() {
  const [tableState, setTableState] = useState<TableDemoState>('loaded');
  const states: Array<{ value: TableDemoState; label: string }> = [
    { value: 'loaded', label: 'Loaded' },
    { value: 'loading', label: 'Loading' },
    { value: 'empty', label: 'Empty' },
    { value: 'error', label: 'Error' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {states.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={tableState === value ? 'default' : 'outline'}
            onClick={() => setTableState(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      <DataTable
        label="Showtimes"
        columns={showtimeColumns}
        data={tableState === 'empty' ? [] : demoShowtimes}
        isLoading={tableState === 'loading'}
        error={tableState === 'error' ? demoTableError : undefined}
        onRetry={() => {
          setTableState('loaded');
          toast.info('Retried loading showtimes');
        }}
        pageSize={5}
        getRowId={(row) => row.id}
      />
    </div>
  );
}

function DemoForm() {
  const form = useForm<z.infer<typeof demoSchema>>({
    resolver: zodResolver(demoSchema),
    defaultValues: { email: '' },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(() => {})} className="max-w-sm space-y-4">
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Email tài khoản <span className="text-required">*</span>
              </FormLabel>
              <FormControl>
                <Input placeholder="Nhập email của bạn" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit">GỬI</Button>
      </form>
    </Form>
  );
}

export function UiDemo() {
  const [otp, setOtp] = useState('');
  const { remaining, isRunning, start } = useCountdown();

  return (
    <Container className={cn(headerOffset, 'space-y-10 pb-12')}>
      <h1 className="text-2xl font-extrabold">Design system demo</h1>

      <Section title="Màu sắc">
        <div className="flex flex-wrap gap-3">
          {swatches.map(({ name, className }) => (
            <div key={name} className="w-24 space-y-1">
              <div className={`h-12 rounded-lg border border-border ${className}`} />
              <p className="text-xs text-muted-foreground">{name}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Button">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Mặc định</Button>
          <Button variant="secondary">Phụ</Button>
          <Button variant="outline">Viền</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Xoá</Button>
          <Button variant="link">Xem tất cả</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm">Nhỏ</Button>
          <Button size="default">Vừa</Button>
          <Button size="lg">Mua vé</Button>
          <Button size="icon" aria-label="Tuỳ chọn">
            +
          </Button>
          <Button disabled>Vô hiệu</Button>
        </div>
      </Section>

      <Section title="Input">
        <div className="grid max-w-sm gap-4">
          <Input defaultValue="member@cts.vn" aria-label="Email" />
          <Input placeholder="Nhập email của bạn" aria-label="Email trống" />
          <Input disabled placeholder="Bị vô hiệu" aria-label="Email vô hiệu" />
          <Input aria-invalid defaultValue="sai định dạng" aria-label="Email lỗi" />
        </div>
      </Section>

      <Section title="PasswordInput">
        <div className="max-w-sm">
          <PasswordInput placeholder="Nhập mật khẩu" aria-label="Mật khẩu" />
        </div>
      </Section>

      <Section title="Select">
        <Select>
          <SelectTrigger className="w-56" aria-label="Trạng thái">
            <SelectValue placeholder="Tất cả trạng thái" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="now">Đang chiếu</SelectItem>
            <SelectItem value="soon">Sắp chiếu</SelectItem>
          </SelectContent>
        </Select>
      </Section>

      <Section title="Checkbox">
        <div className="flex flex-wrap items-center gap-6">
          <Label className="flex items-center gap-2">
            <Checkbox /> Chưa chọn
          </Label>
          <Label className="flex items-center gap-2">
            <Checkbox defaultChecked /> Lưu mật khẩu đăng nhập
          </Label>
          <Label className="flex items-center gap-2">
            <Checkbox disabled /> Vô hiệu
          </Label>
        </div>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="login" className="max-w-md">
          <TabsList>
            <TabsTrigger value="login">Đăng nhập</TabsTrigger>
            <TabsTrigger value="register">Đăng ký</TabsTrigger>
          </TabsList>
          <TabsContent value="login">
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="demo-email">
                  Email tài khoản <span className="text-required">*</span>
                </Label>
                <Input id="demo-email" placeholder="Nhập email của bạn" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="demo-password">
                  Mật khẩu <span className="text-required">*</span>
                </Label>
                <PasswordInput id="demo-password" placeholder="Nhập mật khẩu" />
              </div>
              <Label className="flex items-center gap-2">
                <Checkbox defaultChecked /> Lưu mật khẩu đăng nhập
              </Label>
              <Button className="w-full uppercase">Đăng nhập</Button>
            </div>
          </TabsContent>
          <TabsContent value="register">
            <p className="text-sm text-muted-foreground">Form đăng ký sẽ có ở Sprint 1.</p>
          </TabsContent>
        </Tabs>
      </Section>

      <Section title="OtpInput">
        <div className="space-y-4">
          <OtpInput value={otp} onChange={setOtp} onComplete={(v) => setOtp(v)} />
          <OtpInput value="123" onChange={() => {}} aria-invalid />
          <OtpInput value="" onChange={() => {}} disabled />
          <Button size="sm" variant="secondary" disabled={isRunning} onClick={() => start(60)}>
            {isRunning ? `Gửi lại mã (${remaining}s)` : 'Gửi lại mã'}
          </Button>
        </div>
      </Section>

      <Section title="Form (react-hook-form + zod)">
        <DemoForm />
      </Section>

      <Section title="Alert">
        <div className="grid max-w-xl gap-3">
          <Alert variant="info">
            <InfoIcon />
            <AlertTitle>Heads up</AlertTitle>
            <AlertDescription>
              Tickets can be cancelled up to 2 hours before showtime.
            </AlertDescription>
          </Alert>
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>Seats held for 10 minutes</AlertTitle>
            <AlertDescription>
              Complete payment before the timer runs out to keep your selected seats.
            </AlertDescription>
          </Alert>
          <Alert variant="error">
            <OctagonXIcon />
            <AlertTitle>Payment failed</AlertTitle>
            <AlertDescription>
              Your card could not be charged. Try another payment method.
            </AlertDescription>
          </Alert>
        </div>
      </Section>

      <Section title="Toast">
        <div className="flex flex-wrap gap-3">
          <Button size="sm" onClick={() => toast.success('Profile updated')}>
            Success toast
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => toast.error('Something went wrong. Please try again.')}
          >
            Error toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => toast.info('A verification code was sent to your email.')}
          >
            Info toast
          </Button>
        </div>
      </Section>

      <Section title="Dialog">
        <div className="flex flex-wrap gap-3">
          <ConfirmDialog
            title="Confirm booking"
            description="Your selected seats will be locked and tickets sent to your email."
            confirmLabel="Confirm"
            onConfirm={() => toast.success('Booking confirmed')}
            trigger={<Button variant="secondary">Open confirm dialog</Button>}
          />
          <ConfirmDialog
            title="Sign out this device?"
            description="This device will need to sign in again to access your account."
            confirmLabel="Sign out"
            variant="destructive"
            onConfirm={() => toast.success('Device signed out')}
            trigger={<Button variant="destructive">Open destructive dialog</Button>}
          />
        </div>
      </Section>

      <Section title="Skeleton">
        <div className="flex max-w-sm items-center gap-4 rounded-xl border border-border bg-panel p-4">
          <Skeleton className="size-12 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      </Section>

      <Section title="DataTable">
        <DemoDataTable />
      </Section>
    </Container>
  );
}
