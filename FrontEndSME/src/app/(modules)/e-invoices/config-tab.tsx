"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  previewEInvoiceAction, saveEInvoiceConfigAction,
  type EInvoiceConfig, type EInvoiceConfigResponse, type EInvoiceProvider,
} from "@/app/actions/einvoice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { VAT_OPTIONS } from "./issue-dialog";

const CONFIDENCE_LABELS: Record<EInvoiceProvider["confidence"], string> = {
  official_doc: "Theo tài liệu hãng",
  community: "Theo nguồn cộng đồng",
  custom: "Tự điền",
};

const toText = (template: unknown): string => JSON.stringify(template, null, 2);

interface ConfigTabProps {
  data: EInvoiceConfigResponse;
  canEdit: boolean;
}

export function ConfigTab({ data, canEdit }: ConfigTabProps) {
  const queryClient = useQueryClient();
  const providers = data.status.supported_providers;
  const [config, setConfig] = React.useState(data.config);
  const presetOf = (code: string) => providers.find((p) => p.code === code);
  const provider = presetOf(config.provider);
  const [templateText, setTemplateText] = React.useState(toText(data.config.customTemplate ?? provider?.template));
  const [preview, setPreview] = React.useState("");

  const set = <K extends keyof EInvoiceConfig>(key: K, value: EInvoiceConfig[K]) =>
    setConfig((prev) => ({ ...prev, [key]: value }));

  /** Mẫu không đổi so với mẫu gốc thì không lưu bản riêng, để sau này nhận bản sửa của hệ thống. */
  const collect = (): EInvoiceConfig | null => {
    try {
      const parsed: unknown = JSON.parse(templateText);
      const isPreset = toText(parsed) === toText(provider?.template);
      return { ...config, customTemplate: isPreset ? null : parsed };
    } catch {
      toast.error("Mẫu kết nối không phải JSON hợp lệ");
      return null;
    }
  };

  const save = useMutation({
    mutationFn: saveEInvoiceConfigAction,
    onSuccess: async (result) => {
      if (!result.success) return void toast.error(result.message);
      toast.success(result.message);
      await queryClient.invalidateQueries({ queryKey: ["einvoices"] });
    },
  });
  const test = useMutation({
    mutationFn: previewEInvoiceAction,
    onSuccess: (result) => {
      if (!result.success || !result.data) return void toast.error(result.message);
      const { method, url, headers, body = "" } = result.data;
      let pretty = body;
      try {
        pretty = toText(JSON.parse(body));
      } catch {
        // Nội dung XML: hiển thị nguyên văn.
      }
      setPreview(`${method} ${url}\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${pretty}`);
    },
  });
  const submit = (action: (config: EInvoiceConfig) => void) => {
    const next = collect();
    if (next) action(next);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nhà cung cấp</CardTitle>
          <CardDescription>Tài khoản và mật khẩu đặt trong biến môi trường của server, không lưu ở đây.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="provider">Hãng hóa đơn điện tử</Label>
            <Select
              value={config.provider}
              onValueChange={(code) => {
                set("provider", code);
                setTemplateText(toText(presetOf(code)?.template));
                setPreview("");
              }}
            >
              <SelectTrigger id="provider"><SelectValue /></SelectTrigger>
              <SelectContent>
                {providers.map((p) => <SelectItem key={p.code} value={p.code}>{p.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {provider && (
              <p className="text-xs text-muted-foreground">
                <Badge variant="outline" className="mr-1.5">{CONFIDENCE_LABELS[provider.confidence]}</Badge>
                {provider.note}
              </p>
            )}
            {provider && (
              <p className="text-xs text-muted-foreground">Biến môi trường cần đặt: {provider.credentials.join(", ")}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="base-url">Địa chỉ API (dùng môi trường test trước)</Label>
            <Input id="base-url" placeholder="https://..." value={config.baseUrl} onChange={(e) => set("baseUrl", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="series">Ký hiệu</Label>
              <Input id="series" placeholder="1C26TAA" value={config.series} onChange={(e) => set("series", e.target.value.toUpperCase())} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-code">Mẫu số (nếu hãng yêu cầu)</Label>
              <Input id="template-code" placeholder="1/001" value={config.templateCode} onChange={(e) => set("templateCode", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="default-tax">Thuế suất mặc định</Label>
            <Select value={String(config.defaultTaxRate)} onValueChange={(v) => set("defaultTaxRate", Number(v))}>
              <SelectTrigger id="default-tax"><SelectValue /></SelectTrigger>
              <SelectContent>
                {VAT_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mode">Chế độ</Label>
            <Select value={config.mode} onValueChange={(v) => set("mode", v === "live" ? "live" : "mock")}>
              <SelectTrigger id="mode"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mock">Xem trước, không gửi đi</SelectItem>
                <SelectItem value="live">Phát hành thật</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="auto-pos" checked={config.autoIssuePos} onCheckedChange={(v) => set("autoIssuePos", v === true)} />
            <Label htmlFor="auto-pos">Tự xuất hóa đơn sau mỗi đơn POS (chỉ khi phát hành thật)</Label>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={test.isPending} onClick={() => submit(test.mutate)}>Xem request mẫu</Button>
            <Button disabled={!canEdit || save.isPending} onClick={() => submit(save.mutate)}>Lưu cấu hình</Button>
          </div>
          {!canEdit && <p className="text-xs text-muted-foreground">Chỉ quản trị viên được lưu cấu hình này.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mẫu kết nối</CardTitle>
          <CardDescription>
            Sửa đường dẫn, tên trường và cách đọc kết quả theo tài liệu của hãng. Biến có dạng {"{{invoice.total}}"}; danh sách hàng dùng $each và $item.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Textarea
            aria-label="Mẫu kết nối dạng JSON"
            className="h-96 font-mono text-xs"
            spellCheck={false}
            value={templateText}
            onChange={(e) => setTemplateText(e.target.value)}
          />
          <Button variant="outline" className="justify-self-start" onClick={() => setTemplateText(toText(provider?.template))}>
            Khôi phục mẫu gốc
          </Button>
          {preview && <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">{preview}</pre>}
        </CardContent>
      </Card>
    </div>
  );
}
