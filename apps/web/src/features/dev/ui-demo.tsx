// Trang demo design system, chỉ có ở môi trường dev (route /dev/ui).
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCountdown } from '@/hooks/use-countdown';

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
];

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
    <div className="space-y-10">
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
    </div>
  );
}
