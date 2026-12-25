"use client";

import * as React from "react";
import { IconCloudOff, IconCloudUpload } from "@tabler/icons-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { QueuedOrder } from "@/lib/pos-offline/types";

const formatVnd = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

interface OfflineOrdersProps {
  isOffline: boolean;
  needsLogin: boolean;
  orders: QueuedOrder[];
  cashierId: string;
  onRetry: (id: string) => Promise<void>;
}

/** Trạng thái mạng và danh sách đơn còn nằm trên máy. */
export function OfflineOrders({ isOffline, needsLogin, orders, cashierId, onRetry }: OfflineOrdersProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [retryingId, setRetryingId] = React.useState("");
  const rejectedCount = orders.filter((order) => order.status === "rejected").length;

  if (!isOffline && orders.length === 0) return null;

  const describe = (order: QueuedOrder): string => {
    if (order.status === "rejected") return `Server từ chối: ${order.error}`;
    if (order.cashier.id !== cashierId) return `Chờ ${order.cashier.name} đăng nhập để gửi`;
    return "Chờ có mạng để gửi";
  };

  return (
    <>
      <Button
        size="sm"
        variant={rejectedCount > 0 ? "destructive" : "outline"}
        className="h-8 gap-1.5 text-xs"
        onClick={() => setIsOpen(true)}
      >
        {isOffline ? <IconCloudOff className="size-4" /> : <IconCloudUpload className="size-4" />}
        {isOffline ? "Mất mạng" : rejectedCount > 0 ? "Đơn cần xử lý" : "Đang đồng bộ"}
        {orders.length > 0 && <Badge variant="secondary">{orders.length} đơn chờ</Badge>}
      </Button>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Đơn lưu trên máy này</DialogTitle>
            <DialogDescription>
              Đơn tự gửi khi có mạng. Không xóa dữ liệu trình duyệt khi danh sách này còn đơn.
            </DialogDescription>
          </DialogHeader>
          {needsLogin && (
            <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm">
              Phiên đăng nhập đã hết. Đăng nhập lại rồi mở quầy POS để gửi các đơn này.
            </p>
          )}
          <ul className="max-h-80 divide-y overflow-y-auto text-sm">
            {orders.length === 0 && <li className="py-6 text-center text-muted-foreground">Chưa có đơn nào.</li>}
            {orders.map((order) => (
              <li key={order.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <p>
                    <span className="font-mono text-xs">{order.tempCode}</span> · <b>{formatVnd(order.total)}</b> ·{" "}
                    {new Date(order.soldAt).toLocaleString("vi-VN")}
                  </p>
                  <p className="text-xs text-muted-foreground">{describe(order)}</p>
                </div>
                {order.status === "rejected" && order.cashier.id === cashierId && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retryingId !== "" || isOffline}
                    onClick={async () => {
                      setRetryingId(order.id);
                      await onRetry(order.id).catch(() => undefined);
                      setRetryingId("");
                    }}
                  >
                    {retryingId === order.id ? "Đang gửi..." : "Gửi lại"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {rejectedCount > 0 && (
            <p className="text-xs text-muted-foreground">
              Đơn bị từ chối thường do kho trên hệ thống không đủ. Nhờ thủ kho điều chỉnh tồn rồi bấm Gửi lại.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsOpen(false)}>Đóng</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface ConfirmTransferDialogProps {
  amount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Mất mạng thì hệ thống không tự đối chiếu được tiền chuyển khoản, thu ngân phải tự xác nhận. */
export function ConfirmTransferDialog({ amount, onCancel, onConfirm }: ConfirmTransferDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Đã nhận {formatVnd(amount)} chuyển khoản chưa?</DialogTitle>
          <DialogDescription>
            Quầy đang mất mạng nên không kiểm tra được giao dịch. Chỉ xác nhận khi tiền đã vào tài khoản cửa hàng,
            không dựa vào ảnh chụp màn hình của khách.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Chưa nhận</Button>
          <Button onClick={onConfirm}>Đã thấy tiền vào tài khoản</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
