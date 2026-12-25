"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  IconShoppingCart,
  IconBarcode,
  IconSearch,
  IconTrash,
  IconPlus,
  IconMinus,
  IconCreditCard,
  IconCash,
  IconPrinter,
  IconCheck,
  IconReceipt,
  IconUser,
  IconArrowLeft,
  IconRefresh,
  IconVolume,
  IconVolumeOff,
} from "@tabler/icons-react";
import Link from "next/link";
import { toast } from "sonner";
import { playSuccessBeep, playErrorBeep } from "@/lib/audio-feedback";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useMyProfile } from "@/hooks/use-account";
import { useProductList } from "@/hooks/use-product";
import { fetchDoiTacAction, type DoiTacItem } from "@/app/actions/partner";
import {
  fetchSmartCartInsightsAction,
  type PosCheckoutPayload,
  type PosOrderItemPayload,
  type PosProductItem,
  type SmartCrossSellItem,
  type CartMarginGuardResult,
} from "@/app/actions/pos";
import { printPosThermalReceipt, type PosReceiptData } from "@/lib/barcode";
import { VietQRDialog } from "@/components/payment/vietqr-dialog";
import { PosShiftBar } from "@/components/pos/pos-shift-bar";
import { ConfirmTransferDialog, OfflineOrders } from "@/components/pos/offline-orders";
import { usePosOffline } from "@/hooks/use-pos-offline";
import { toTransferCode } from "@/lib/pos-offline/checkout-client";
import {
  validatePromotionAction,
  lookupCustomerLoyaltyAction,
  type CustomerLoyaltyLookup,
} from "@/app/actions/promotions";

interface CartItem {
  san_pham_id: string;
  ma_sp: string;
  ten_sp: string;
  don_gia: number;
  so_luong: number;
  don_vi: string;
  so_luong_ton: number;
}

interface HeldCartTab {
  id: string;
  label: string;
  cart: CartItem[];
  customerName: string;
  customerPhone: string;
  discount: number;
  paymentMethod: "tien_mat" | "chuyen_khoan";
  cashGiven: number;
  notes: string;
  /** Giữ nguyên qua các lần bấm thanh toán của cùng một giỏ, để server không ghi trùng. */
  clientOrderId?: string;
}

const EMPTY_PRODUCTS: PosProductItem[] = [];

const POS_STORAGE_KEY = "sme_pos_multi_carts_v1";

const createDefaultTab = (index = 1): HeldCartTab => ({
  id: `tab-${Date.now()}-${index}`,
  label: `HĐ #${index}`,
  cart: [],
  customerName: "Khách lẻ tại quầy",
  customerPhone: "",
  discount: 0,
  paymentMethod: "tien_mat",
  cashGiven: 0,
  notes: "",
});

/** Đơn đã chốt nội dung lúc bấm thanh toán: giá, giảm giá và giờ bán không đổi khi đồng bộ sau. */
interface CheckoutDraft {
  id: string;
  soldAt: string;
  payload: PosCheckoutPayload;
  receipt: Omit<PosReceiptData, "orderCode">;
}

export default function PosCashierPage() {
  const { data: profile, refetch: refetchProfile } = useMyProfile();

  // Data
  const { data: productRes, refetch: refetchProducts } = useProductList({
    page: 1,
    limit: 100,
    name: "",
  });
  const serverProducts = (productRes?.data?.items as PosProductItem[] | undefined) ?? EMPTY_PRODUCTS;

  const [shiftRefreshKey, setShiftRefreshKey] = useState<number>(0);
  const signedInCashier = profile?._id
    ? { id: String(profile._id), name: profile.ho_ten || profile.tai_khoan || "Thu ngân" }
    : null;
  const offline = usePosOffline({
    cashier: signedInCashier,
    products: serverProducts,
    onSynced: (count) => {
      toast.success(`Đã gửi ${count} đơn bán lúc mất mạng lên hệ thống`);
      setShiftRefreshKey((key) => key + 1);
      void refetchProducts();
    },
    onReconnect: () => {
      void refetchProfile();
      void refetchProducts();
    },
  });
  const cashier = signedInCashier ?? offline.snapshot?.cashier ?? null;
  const cashierName = cashier?.name ?? "Thu ngân";

  // Mất mạng thì dùng danh mục đã lưu; tồn hiển thị trừ sẵn hàng của các đơn chưa gửi.
  const products = useMemo(() => {
    const source = serverProducts.length > 0 ? serverProducts : offline.snapshot?.products ?? EMPTY_PRODUCTS;
    const queuedQuantity = new Map<string, number>();
    for (const order of offline.orders) {
      for (const line of order.payload.san_pham) {
        queuedQuantity.set(line.san_pham_id, (queuedQuantity.get(line.san_pham_id) ?? 0) + line.so_luong);
      }
    }
    return source.map((p) => ({ ...p, so_luong: Math.max(0, Number(p.so_luong ?? 0) - (queuedQuantity.get(p._id) ?? 0)) }));
  }, [serverProducts, offline.snapshot, offline.orders]);

  const [customers, setCustomers] = useState<DoiTacItem[]>([]);

  // Multi-Cart Tabs (persisted in localStorage)
  const [tabs, setTabs] = useState<HeldCartTab[]>(() => [createDefaultTab(1)]);
  const [activeTabId, setActiveTabId] = useState<string>("");
  const [hydratedCarts, setHydratedCarts] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(POS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.tabs) && parsed.tabs.length > 0) {
          setTabs(parsed.tabs);
          setActiveTabId(parsed.activeTabId || parsed.tabs[0].id);
          setHydratedCarts(true);
          return;
        }
      }
    } catch {
      // Ignore storage error
    }
    setActiveTabId((prev) => prev || tabs[0].id);
    setHydratedCarts(true);
  }, []);

  useEffect(() => {
    if (!hydratedCarts) return;
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({ tabs, activeTabId }));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabs, activeTabId, hydratedCarts]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const updateActiveTab = React.useCallback(
    (updater: (tab: HeldCartTab) => HeldCartTab) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === (activeTab?.id || prev[0]?.id) ? updater(t) : t))
      );
    },
    [activeTab?.id]
  );

  const selectedCustomerName = activeTab.customerName;
  const selectedCustomerPhone = activeTab.customerPhone;
  const cart = activeTab.cart;
  const discount = activeTab.discount;
  const paymentMethod = activeTab.paymentMethod;
  const cashGiven = activeTab.cashGiven;
  const notes = activeTab.notes;

  const setSelectedCustomerName = (val: string) =>
    updateActiveTab((t) => ({ ...t, customerName: val }));
  const setSelectedCustomerPhone = (val: string) =>
    updateActiveTab((t) => ({ ...t, customerPhone: val }));
  const setCart = (updater: CartItem[] | ((prev: CartItem[]) => CartItem[])) =>
    updateActiveTab((t) => ({
      ...t,
      cart: typeof updater === "function" ? updater(t.cart) : updater,
    }));
  const setDiscount = (val: number) => updateActiveTab((t) => ({ ...t, discount: val }));
  const setPaymentMethod = (val: "tien_mat" | "chuyen_khoan") =>
    updateActiveTab((t) => ({ ...t, paymentMethod: val }));
  const setCashGiven = (val: number) => updateActiveTab((t) => ({ ...t, cashGiven: val }));
  const setNotes = (val: string) => updateActiveTab((t) => ({ ...t, notes: val }));

  // Gợi ý bán chéo (Cross-sell) & Cảnh báo biên lợi nhuận (Margin Guard)
  const [crossSellItems, setCrossSellItems] = useState<SmartCrossSellItem[]>([]);
  const [marginGuard, setMarginGuard] = useState<CartMarginGuardResult | null>(null);

  useEffect(() => {
    if (cart.length === 0) {
      setCrossSellItems([]);
      setMarginGuard(null);
      return;
    }
    const timer = setTimeout(() => {
      fetchSmartCartInsightsAction({
        items: cart.map((c) => ({
          san_pham_id: c.san_pham_id,
          ma_sp: c.ma_sp,
          don_gia: c.don_gia,
          so_luong: c.so_luong,
        })),
        discountAmount: Number(discount) || 0,
        minMarginPct: 10,
      }).then((res) => {
        if (res.success && res.data) {
          setCrossSellItems(res.data.recommendations || []);
          setMarginGuard(res.data.marginGuard || null);
        }
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [cart, discount]);

  const handleAddHeldTab = () => {
    if (tabs.length >= 5) {
      toast.warning("Tối đa 5 hóa đơn lưu tạm cùng lúc");
      return;
    }
    const maxNum = tabs.reduce((max, t) => {
      const m = t.label.match(/#(\d+)/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const nextIdx = maxNum + 1;
    const newTab = createDefaultTab(nextIdx);
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    toast.info(`Đã mở ${newTab.label} (giữ nguyên hóa đơn cũ)`);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) {
      clearCart();
      return;
    }
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTab.id === tabId) {
      setActiveTabId(remaining[0].id);
    }
  };

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [couponInput, setCouponInput] = useState<string>("");
  const [appliedCoupon, setAppliedCoupon] = useState<string>("");
  const [customerLoyalty, setCustomerLoyalty] = useState<CustomerLoyaltyLookup | null>(null);
  const [redeemPoints, setRedeemPoints] = useState<number>(0);

  // Tự động tra cứu điểm tích lũy Loyalty khi chọn khách hàng có SĐT
  useEffect(() => {
    if (!selectedCustomerPhone || selectedCustomerPhone.trim().length < 4) {
      setCustomerLoyalty(null);
      setRedeemPoints(0);
      return;
    }
    lookupCustomerLoyaltyAction(selectedCustomerPhone.trim()).then((res) => {
      if (res.success && res.data) {
        setCustomerLoyalty(res.data);
      } else {
        setCustomerLoyalty(null);
      }
      setRedeemPoints(0);
    });
  }, [selectedCustomerPhone]);

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const res = await validatePromotionAction({
      code,
      orderAmount: subtotal,
      customerKey: selectedCustomerPhone || selectedCustomerName,
    });
    if (res.success && res.data) {
      setAppliedCoupon(res.data.code);
      setDiscount(res.data.discountAmount);
      toast.success(res.data.message || `Áp dụng mã ${res.data.code} thành công`);
    } else {
      toast.error(res.error || "Mã khuyến mãi không hợp lệ");
    }
  };

  // Success Dialog
  const [completedOrder, setCompletedOrder] = useState<PosReceiptData | null>(null);
  const [isSavedOffline, setIsSavedOffline] = useState<boolean>(false);
  const [pendingTransfer, setPendingTransfer] = useState<CheckoutDraft | null>(null);
  const [showSuccessDialog, setShowSuccessDialog] = useState<boolean>(false);
  const [showQRDialog, setShowQRDialog] = useState<boolean>(false);

  // Real-time clock
  const [currentTime, setCurrentTime] = useState<string>("");
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleDateString("vi-VN") + " " + now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Load Customers
  useEffect(() => {
    fetchDoiTacAction({ loai_doi_tac: "khach_hang", limit: 50 }).then((res) => {
      if (res.success && res.items) {
        setCustomers(res.items);
      }
    });
  }, []);

  // Categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      const category = p.danh_muc || p.loai;
      if (category) set.add(category);
    }
    return Array.from(set);
  }, [products]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchSearch =
        !searchTerm ||
        (p.ten_sp || "").toLowerCase().includes(searchTerm.toLowerCase().trim()) ||
        (p.ma_sp || "").toLowerCase().includes(searchTerm.toLowerCase().trim());
      const matchCat =
        selectedCategory === "all" ||
        (p.danh_muc || p.loai) === selectedCategory;
      return matchSearch && matchCat;
    });
  }, [products, searchTerm, selectedCategory]);

  // Cart Operations
  const addToCart = (product: PosProductItem) => {
    const id = product._id;
    const stock = Number(product.so_luong ?? 0);

    setCart((prev) => {
      const existingIdx = prev.findIndex((item) => item.san_pham_id === id);
      if (existingIdx >= 0) {
        const item = prev[existingIdx];
        if (item.so_luong >= stock) {
          playErrorBeep(soundEnabled);
          toast.warning(`Kho chỉ còn ${stock} ${product.don_vi || "sản phẩm"}`);
          return prev;
        }
        playSuccessBeep(soundEnabled);
        const updated = [...prev];
        updated[existingIdx] = { ...item, so_luong: item.so_luong + 1 };
        return updated;
      } else {
        if (stock <= 0) {
          playErrorBeep(soundEnabled);
          toast.warning("Sản phẩm này hiện đang hết hàng trong kho!");
          return prev;
        }
        playSuccessBeep(soundEnabled);
        return [
          ...prev,
          {
            san_pham_id: id,
            ma_sp: product.ma_sp,
            ten_sp: product.ten_sp,
            don_gia: product.gia_ban || product.don_gia || 0,
            so_luong: 1,
            don_vi: product.don_vi || "cái",
            so_luong_ton: stock,
          },
        ];
      }
    });
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) => {
      return prev
        .map((item) => {
          if (item.san_pham_id === id) {
            const newQty = item.so_luong + delta;
            if (newQty > item.so_luong_ton) {
              toast.warning(`Tồn kho chỉ còn ${item.so_luong_ton} ${item.don_vi}`);
              return item;
            }
            return { ...item, so_luong: newQty };
          }
          return item;
        })
        .filter((item) => item.so_luong > 0);
    });
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.san_pham_id !== id));
  };

  const clearCart = () => {
    updateActiveTab((t) => ({
      ...t,
      cart: [],
      customerName: "Khách lẻ tại quầy",
      customerPhone: "",
      discount: 0,
      cashGiven: 0,
      notes: "",
      clientOrderId: undefined,
    }));
  };

  // Barcode / Scanner input handler
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchTerm.trim().toLowerCase();
    if (!query) return;

    // Look for exact SKU match first
    const exact = products.find((p) => (p.ma_sp || "").toLowerCase() === query);
    if (exact) {
      addToCart(exact);
      setSearchTerm("");
      toast.success(`Đã thêm: ${exact.ten_sp}`);
      return;
    }

    // Look for single matching item
    const matched = products.filter(
      (p) =>
        (p.ma_sp || "").toLowerCase().includes(query) ||
        (p.ten_sp || "").toLowerCase().includes(query)
    );
    if (matched.length === 1) {
      addToCart(matched[0]);
      setSearchTerm("");
      toast.success(`Đã thêm: ${matched[0].ten_sp}`);
    } else if (matched.length === 0) {
      playErrorBeep(soundEnabled);
      toast.error(`Không tìm thấy sản phẩm với mã "${query}"`);
    }
  };

  // Calculations
  const subtotal = useMemo(() => {
    return cart.reduce((sum, it) => sum + it.don_gia * it.so_luong, 0);
  }, [cart]);

  const grandTotal = useMemo(() => {
    return Math.max(0, subtotal - (Number(discount) || 0));
  }, [subtotal, discount]);

  const changeAmount = useMemo(() => {
    if (cashGiven <= 0) return 0;
    return Math.max(0, cashGiven - grandTotal);
  }, [cashGiven, grandTotal]);

  // Set exact cash
  const handleExactCash = () => {
    setCashGiven(grandTotal);
  };

  /** Mã đơn gắn với giỏ hàng ngay khi hiện QR, để nội dung chuyển khoản không đổi giữa chừng. */
  const ensureClientOrderId = (): string => {
    const id = activeTab.clientOrderId ?? offline.createOrderId();
    if (!activeTab.clientOrderId) updateActiveTab((tab) => ({ ...tab, clientOrderId: id }));
    return id;
  };

  const openQrDialog = () => {
    if (cart.length === 0 || offline.isOffline) return;
    ensureClientOrderId();
    setShowQRDialog(true);
  };

  const createDraft = (): CheckoutDraft => {
    const id = ensureClientOrderId();
    const paidAmount = cashGiven > 0 ? cashGiven : grandTotal;
    const items: PosOrderItemPayload[] = cart.map((c) => ({
      san_pham_id: c.san_pham_id,
      ma_sp: c.ma_sp,
      ten_sp: c.ten_sp,
      don_gia: c.don_gia,
      so_luong: c.so_luong,
      thanh_tien: c.don_gia * c.so_luong,
      don_vi: c.don_vi,
      loai_hang: "san_pham",
    }));
    return {
      id,
      soldAt: new Date().toISOString(),
      payload: {
        client_order_id: id,
        khach_hang_ten: selectedCustomerName || "Khách lẻ tại quầy",
        so_dien_thoai: selectedCustomerPhone,
        san_pham: items,
        giam_gia: discount,
        coupon_code: appliedCoupon || undefined,
        loyalty_points_redeem: redeemPoints > 0 ? redeemPoints : undefined,
        phuong_thuc_tt: paymentMethod,
        tien_khach_dua: paidAmount,
        ghi_chu: notes || "Bán lẻ tại quầy POS",
      },
      receipt: {
        createdAt: currentTime,
        cashierName,
        customerName: selectedCustomerName,
        customerPhone: selectedCustomerPhone,
        items: items.map((it) => ({ name: it.ten_sp, code: it.ma_sp, quantity: it.so_luong, price: it.don_gia, total: it.thanh_tien })),
        subtotal,
        discount,
        total: grandTotal,
        paidAmount,
        changeAmount: Math.max(0, paidAmount - grandTotal),
        paymentMethod,
        notes,
      },
    };
  };

  const completeSale = (draft: CheckoutDraft, orderCode: string, savedOffline: boolean) => {
    const receipt: PosReceiptData = { ...draft.receipt, orderCode };
    setAppliedCoupon("");
    setCouponInput("");
    setRedeemPoints(0);
    setCompletedOrder(receipt);
    setIsSavedOffline(savedOffline);
    setShowSuccessDialog(true);
    playSuccessBeep(soundEnabled);
    printPosThermalReceipt(receipt);
    clearCart();
  };

  const saveOffline = async (draft: CheckoutDraft) => {
    if (!cashier) {
      toast.error("Chưa biết thu ngân nào đang bán. Cần mở quầy POS khi có mạng ít nhất một lần trên máy này.");
      return;
    }
    try {
      const { tempCode } = await offline.enqueue({
        id: draft.id, payload: draft.payload, total: draft.receipt.total, soldAt: draft.soldAt, cashier,
      });
      completeSale(draft, tempCode, true);
    } catch {
      toast.error("Không lưu được đơn trên máy này. Giỏ hàng vẫn còn, chưa ghi nhận thanh toán.", { duration: 10_000 });
    }
  };

  // Chặn bấm F9 hai lần liên tiếp trước khi giao diện kịp khóa nút.
  const isCheckingOutRef = useRef(false);

  // Checkout Action
  const handleCheckout = async () => {
    if (isCheckingOutRef.current || pendingTransfer) return;
    if (cart.length === 0) {
      toast.warning("Giỏ hàng đang trống! Vui lòng chọn sản phẩm.");
      return;
    }

    if (paymentMethod === "tien_mat" && cashGiven > 0 && cashGiven < grandTotal) {
      toast.warning("Tiền khách đưa chưa đủ để thanh toán!");
      return;
    }

    if (offline.isOffline && (appliedCoupon || redeemPoints > 0)) {
      setAppliedCoupon("");
      setCouponInput("");
      setRedeemPoints(0);
      setDiscount(0);
      toast.error("Mất mạng nên không dùng được mã giảm giá và điểm. Đã bỏ giảm giá, kiểm tra lại số tiền rồi thanh toán.");
      return;
    }

    isCheckingOutRef.current = true;
    setIsSubmitting(true);
    try {
      const draft = createDraft();
      const outcome = await offline.checkout(draft.payload);
      if (outcome.kind === "done") {
        const earned = outcome.data.loyalty?.earned ?? 0;
        if (earned > 0) toast.info(`Đã cộng +${earned} điểm tích lũy cho khách hàng`);
        toast.success("Thanh toán thành công & Đã tự động trừ kho và ghi sổ quỹ!");
        completeSale(draft, outcome.data.ma_dh, false);
        setShiftRefreshKey((k) => k + 1);
        void refetchProducts();
      } else if (outcome.kind === "rejected") {
        toast.error(outcome.message);
      } else if (outcome.kind === "unauthenticated") {
        toast.error("Phiên đăng nhập đã hết. Đăng nhập lại rồi thanh toán, giỏ hàng vẫn được giữ.");
      } else if (draft.payload.phuong_thuc_tt === "chuyen_khoan") {
        setPendingTransfer(draft);
      } else {
        await saveOffline(draft);
      }
    } finally {
      isCheckingOutRef.current = false;
      setIsSubmitting(false);
    }
  };

  // Physical Keyboard Shortcuts: F2 (Focus Barcode), F8 (VietQR), F9 (Checkout)
  const handleCheckoutRef = useRef(handleCheckout);
  handleCheckoutRef.current = handleCheckout;
  const openQrDialogRef = useRef(openQrDialog);
  openQrDialogRef.current = openQrDialog;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        barcodeInputRef.current?.focus();
      } else if (e.key === "F8") {
        e.preventDefault();
        setPaymentMethod("chuyen_khoan");
        openQrDialogRef.current();
      } else if (e.key === "F9") {
        e.preventDefault();
        handleCheckoutRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex flex-col h-[calc(100vh-4.5rem)] -m-6 overflow-hidden bg-muted/20">
      {/* POS Top Bar */}
      <header className="h-14 bg-background border-b px-4 flex items-center justify-between gap-4 z-10 shrink-0">
        <div className="flex items-center gap-3">
          <Link href="/dashboard">
            <Button variant="ghost" size="sm" className="gap-1 h-9">
              <IconArrowLeft className="h-4 w-4" /> Thoát POS
            </Button>
          </Link>
          <div className="h-4 w-px bg-border hidden sm:block" />
          <h1 className="font-bold text-lg hidden sm:flex items-center gap-2">
            <IconShoppingCart className="h-5 w-5 text-primary" />
            Quầy Thu Ngân POS
          </h1>
        </div>

        {/* Quick Barcode Scanner Input */}
        <form onSubmit={handleBarcodeSubmit} className="flex-1 max-w-md">
          <div className="relative">
            <IconBarcode className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              ref={barcodeInputRef}
              placeholder="Bắn mã vạch súng quét hoặc gõ mã SP + Enter..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 h-9 bg-muted/40 font-mono text-sm"
              autoFocus
            />
          </div>
        </form>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <OfflineOrders
            isOffline={offline.isOffline}
            needsLogin={offline.needsLogin}
            orders={offline.orders}
            cashierId={cashier?.id ?? ""}
            onRetry={offline.retry}
          />
          <div className="hidden md:flex items-center gap-1 font-medium">
            <IconUser className="h-3.5 w-3.5 text-primary" />
            <span className="text-foreground">{hydratedCarts ? cashierName : "Thu ngân"}</span>
          </div>
          <Badge variant="outline" className="font-mono text-xs hidden lg:inline-flex">
            {currentTime}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSoundEnabled((v) => !v)}
            className="h-8 w-8 p-0"
            title={soundEnabled ? "Tắt âm thanh quét mã" : "Bật âm thanh quét mã"}
          >
            {soundEnabled ? (
              <IconVolume className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <IconVolumeOff className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchProducts()}
            className="h-8 w-8 p-0"
            title="Làm mới tồn kho"
          >
            <IconRefresh className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* POS Cashier Shift Management Bar (Mở ca / Kết ca / Kiểm quỹ) */}
      <div className="px-4 py-1.5 bg-background border-b shrink-0">
        <PosShiftBar
          refreshTrigger={shiftRefreshKey}
          isOffline={offline.isOffline}
          pendingOrderCount={offline.orders.filter((order) => order.status === "pending").length}
        />
      </div>

      {/* POS Main Screen: 2 Columns */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 overflow-hidden">
        {/* Left Section: Product Grid (8 cols on lg) */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col border-r bg-background overflow-hidden">
          {/* Category Filter Pills */}
          <div className="p-3 border-b flex items-center gap-2 overflow-x-auto whitespace-nowrap bg-muted/10 shrink-0">
            <Button
              size="sm"
              variant={selectedCategory === "all" ? "default" : "outline"}
              className="h-7 text-xs rounded-full"
              onClick={() => setSelectedCategory("all")}
            >
              Tất cả ({products.length})
            </Button>
            {categories.map((cat) => (
              <Button
                key={cat}
                size="sm"
                variant={selectedCategory === cat ? "default" : "outline"}
                className="h-7 text-xs rounded-full"
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
          </div>

          {/* Products Grid */}
          <div className="flex-1 p-4 overflow-y-auto">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((p) => {
                const stock = Number(p.so_luong ?? 0);
                const isOutOfStock = stock <= 0;
                const price = p.gia_ban || p.don_gia || 0;

                return (
                  <div
                    key={p._id}
                    onClick={() => !isOutOfStock && addToCart(p)}
                    className={`p-3 rounded-xl border flex flex-col justify-between transition-all select-none ${
                      isOutOfStock
                        ? "opacity-50 cursor-not-allowed bg-muted/30"
                        : "cursor-pointer hover:border-primary hover:shadow-md active:scale-95 bg-card"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1.5">
                        <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                          {p.ma_sp}
                        </Badge>
                        <Badge
                          variant={isOutOfStock ? "destructive" : "secondary"}
                          className="text-[10px] px-1.5 py-0"
                        >
                          {isOutOfStock ? "Hết hàng" : `Tồn: ${stock}`}
                        </Badge>
                      </div>
                      <div className="font-semibold text-sm line-clamp-2 leading-snug">
                        {p.ten_sp}
                      </div>
                    </div>

                    <div className="mt-3 pt-2 border-t flex items-center justify-between">
                      <span className="font-bold text-sm text-primary">
                        {price.toLocaleString("vi-VN")} đ
                      </span>
                      <span className="text-[11px] text-muted-foreground">/{p.don_vi || "cái"}</span>
                    </div>
                  </div>
                );
              })}

              {filteredProducts.length === 0 && (
                <div className="col-span-full text-center py-16 text-muted-foreground text-sm">
                  Không có sản phẩm nào phù hợp với bộ lọc hiện tại.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Section: Cart & Payment Checkout (5 cols on lg) */}
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col bg-background h-full overflow-hidden">
          {/* Multi-Cart Tabs (Hold/Park Bills) */}
          <div className="px-2 pt-2 border-b bg-muted/20 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-t-lg text-xs font-medium cursor-pointer border border-b-0 transition-colors shrink-0 ${
                    isActive
                      ? "bg-background text-primary border-border shadow-2xs"
                      : "bg-muted/40 text-muted-foreground border-transparent hover:bg-muted/70"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.cart.length > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                      {tab.cart.reduce((s, it) => s + it.so_luong, 0)}
                    </Badge>
                  )}
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseTab(tab.id);
                      }}
                      className="ml-0.5 text-muted-foreground hover:text-destructive"
                      title="Đóng tab hóa đơn"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
            {tabs.length < 5 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleAddHeldTab}
                className="h-7 px-2 text-[11px] text-primary hover:bg-primary/10 shrink-0"
                title="Lưu tạm hóa đơn hiện tại & mở hóa đơn mới"
              >
                <IconPlus className="h-3 w-3 mr-0.5" /> Lưu tạm
              </Button>
            )}
          </div>

          {/* Cart Header & Customer Picker */}
          <div className="p-3 border-b space-y-2 bg-muted/10 shrink-0">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-1.5">
                <IconReceipt className="h-4 w-4 text-primary" />
                {activeTab.label} ({cart.length} món)
                <span className="hidden xl:inline-block text-[10px] font-normal text-muted-foreground ml-1">
                  [F2 Quét • F8 QR • F9 Thanh toán]
                </span>
              </span>
              {cart.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearCart}
                  className="h-7 text-xs text-destructive hover:text-destructive gap-1 px-2"
                >
                  <IconTrash className="h-3.5 w-3.5" /> Xóa giỏ
                </Button>
              )}
            </div>

            {/* Customer select box */}
            <div className="flex items-center gap-2">
              <Select
                value={selectedCustomerName}
                onValueChange={(val) => {
                  setSelectedCustomerName(val);
                  const cust = customers.find((c) => c.ten === val);
                  if (cust) setSelectedCustomerPhone(cust.so_dien_thoai || "");
                }}
              >
                <SelectTrigger className="h-8 text-xs flex-1">
                  <SelectValue placeholder="Chọn khách hàng..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Khách lẻ tại quầy">👤 Khách lẻ tại quầy</SelectItem>
                  {customers.map((c) => (
                    <SelectItem key={c._id} value={c.ten}>
                      {c.ten} {c.nhom === "vip" ? "⭐ VIP" : ""} ({c.so_dien_thoai || c.ma_doi_tac})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Cart Items Table */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2 divide-y divide-border/60">
            {cart.map((item) => (
              <div key={item.san_pham_id} className="pt-2 first:pt-0 flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs truncate leading-tight">{item.ten_sp}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {item.don_gia.toLocaleString("vi-VN")} đ / {item.don_vi}
                  </div>
                </div>

                {/* Quantity adjuster */}
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 w-6 p-0 rounded-full"
                    onClick={() => updateQuantity(item.san_pham_id, -1)}
                  >
                    <IconMinus className="h-3 w-3" />
                  </Button>
                  <span className="w-7 text-center font-bold text-xs">{item.so_luong}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 w-6 p-0 rounded-full"
                    onClick={() => updateQuantity(item.san_pham_id, 1)}
                  >
                    <IconPlus className="h-3 w-3" />
                  </Button>
                </div>

                {/* Total & Remove */}
                <div className="text-right shrink-0 min-w-[70px]">
                  <div className="font-bold text-xs">
                    {(item.don_gia * item.so_luong).toLocaleString("vi-VN")} đ
                  </div>
                  <button
                    onClick={() => removeFromCart(item.san_pham_id)}
                    className="text-[10px] text-muted-foreground hover:text-destructive mt-0.5"
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}

            {cart.length === 0 && (
              <div className="text-center py-16 text-muted-foreground text-xs">
                <IconShoppingCart className="h-10 w-10 mx-auto mb-2 opacity-30" />
                Giỏ hàng trống. Click sản phẩm hoặc quét mã barcode để bán hàng.
              </div>
            )}
          </div>

          {/* Payment Details & Calculations (Pinned Bottom) */}
          <div className="p-3 border-t bg-muted/10 space-y-3 shrink-0">
            {/* Cross-sell Recommendations (Khách thường mua kèm) */}
            {crossSellItems.length > 0 && (
              <div className="rounded-lg border border-indigo-200/70 bg-indigo-50/50 dark:bg-indigo-950/20 p-2 space-y-1.5">
                <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  ✨ Khách thường mua kèm:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {crossSellItems.map((rec) => (
                    <button
                      key={rec.san_pham_id}
                      type="button"
                      onClick={() =>
                        addToCart({
                          _id: rec.san_pham_id,
                          ma_sp: rec.ma_sp,
                          ten_sp: rec.ten_sp,
                          don_gia: rec.don_gia,
                          so_luong: rec.so_luong_ton,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[11px] border border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50 transition-colors"
                      title={rec.reason}
                    >
                      <IconPlus className="h-3 w-3 text-indigo-600" />
                      <span className="max-w-[130px] truncate font-medium">{rec.ten_sp}</span>
                      <span className="text-muted-foreground">
                        ({rec.don_gia.toLocaleString("vi-VN")}đ)
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Margin Guard Live Alert */}
            {marginGuard && marginGuard.status !== "HEALTHY" && marginGuard.warningMessage && (
              <div
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium ${
                  marginGuard.status === "LOSS"
                    ? "border-red-300 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                    : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                }`}
              >
                ⚠️ {marginGuard.warningMessage}
              </div>
            )}

            {/* Calculation summary */}
            <div className="space-y-1.5 text-xs">
              {/* Mã khuyến mãi động & Quy đổi điểm Loyalty */}
              <div className="flex items-center gap-1.5 pb-1">
                <Input
                  placeholder="Mã voucher (VD: SME5)..."
                  value={couponInput}
                  disabled={offline.isOffline}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  className="h-7 text-xs font-mono"
                />
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs shrink-0" disabled={offline.isOffline} onClick={handleApplyCoupon}>
                  Áp mã
                </Button>
              </div>
              {customerLoyalty && customerLoyalty.points > 0 && (
                <div className="flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50/60 dark:bg-amber-950/20 px-2 py-1 text-[11px]">
                  <span>
                    🏆 {customerLoyalty.tier.label} · <b>{customerLoyalty.points}</b> điểm
                  </span>
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      min={0}
                      max={customerLoyalty.points}
                      value={redeemPoints}
                      disabled={offline.isOffline}
                      onChange={(e) => {
                        const pts = Math.min(customerLoyalty.points, Math.max(0, Number(e.target.value) || 0));
                        setRedeemPoints(pts);
                        const vndPerPt = customerLoyalty.config?.vnd_per_redeem_point || 1000;
                        const maxPct = customerLoyalty.config?.max_redeem_pct || 50;
                        const maxDisc = Math.round((subtotal * maxPct) / 100);
                        setDiscount(Math.min(maxDisc, pts * vndPerPt));
                      }}
                      className="h-6 w-16 text-xs text-right"
                    />
                    <span className="text-muted-foreground">đổi</span>
                  </div>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Tổng tiền hàng:</span>
                <span className="font-semibold text-foreground">
                  {subtotal.toLocaleString("vi-VN")} đ
                </span>
              </div>
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Chiết khấu / Giảm giá:</span>
                <Input
                  type="number"
                  min="0"
                  value={discount || ""}
                  onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                  placeholder="0 đ"
                  className="w-24 h-6 text-right text-xs py-0 px-1 font-semibold"
                />
              </div>
              <div className="flex justify-between items-center pt-1 border-t text-sm font-bold">
                <span>KHÁCH CẦN TRẢ:</span>
                <span className="text-base text-primary font-black">
                  {grandTotal.toLocaleString("vi-VN")} đ
                </span>
              </div>
            </div>

            {/* Payment Method Switcher */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={paymentMethod === "tien_mat" ? "default" : "outline"}
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() => setPaymentMethod("tien_mat")}
              >
                <IconCash className="h-4 w-4" /> Tiền mặt
              </Button>
              <Button
                type="button"
                variant={paymentMethod === "chuyen_khoan" ? "default" : "outline"}
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() => {
                  setPaymentMethod("chuyen_khoan");
                  openQrDialog();
                }}
              >
                <IconCreditCard className="h-4 w-4" /> {offline.isOffline ? "Chuyển khoản" : "Quét VietQR"}
              </Button>
            </div>

            {/* Cash Given & Quick Amount Buttons */}
            {paymentMethod === "tien_mat" && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs text-muted-foreground whitespace-nowrap">Tiền khách đưa:</Label>
                  <Input
                    type="number"
                    value={cashGiven || ""}
                    onChange={(e) => setCashGiven(Number(e.target.value) || 0)}
                    placeholder="Nhập số tiền..."
                    className="w-32 h-7 text-right text-xs font-bold"
                  />
                </div>

                {/* Quick cash denomination buttons */}
                <div className="grid grid-cols-4 gap-1 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] p-0 font-medium"
                    onClick={handleExactCash}
                  >
                    Đủ tiền
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] p-0 font-medium"
                    onClick={() => setCashGiven(100000)}
                  >
                    100k
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] p-0 font-medium"
                    onClick={() => setCashGiven(200000)}
                  >
                    200k
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] p-0 font-medium"
                    onClick={() => setCashGiven(500000)}
                  >
                    500k
                  </Button>
                </div>

                {/* Change return amount */}
                <div className="flex justify-between items-center text-xs pt-1">
                  <span className="text-muted-foreground">Tiền thối lại:</span>
                  <span className="font-extrabold text-emerald-600 text-sm">
                    {changeAmount.toLocaleString("vi-VN")} đ
                  </span>
                </div>
              </div>
            )}

            {/* Big Checkout Button */}
            <Button
              size="lg"
              className="w-full h-11 text-sm font-bold gap-2 shadow-lg bg-emerald-600 hover:bg-emerald-700 text-white"
              disabled={cart.length === 0 || isSubmitting}
              onClick={handleCheckout}
            >
              <IconPrinter className="h-5 w-5" />
              {isSubmitting ? "Đang xử lý..." : "THANH TOÁN & IN BILL (F9)"}
            </Button>
          </div>
        </div>
      </div>

      {/* Post Checkout Success Modal */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="max-w-md text-center">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center mb-2">
              <IconCheck className="h-6 w-6" />
            </div>
            <DialogTitle className="text-xl font-bold">
              {isSavedOffline ? "Đã Lưu Đơn Trên Máy" : "Thanh Toán Hoàn Tất!"}
            </DialogTitle>
          </DialogHeader>

          {completedOrder && (
            <div className="space-y-3 py-2 text-sm">
              <div className="p-3 rounded-lg bg-muted/40 space-y-1.5 text-xs text-left">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{isSavedOffline ? "Mã tạm:" : "Mã đơn hàng:"}</span>
                  <span className="font-mono font-bold">{completedOrder.orderCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Khách hàng:</span>
                  <span className="font-semibold">{completedOrder.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tổng thanh toán:</span>
                  <span className="font-bold text-primary">
                    {completedOrder.total.toLocaleString("vi-VN")} đ
                  </span>
                </div>
                {completedOrder.changeAmount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-bold">
                    <span>Tiền thối trả khách:</span>
                    <span>{completedOrder.changeAmount.toLocaleString("vi-VN")} đ</span>
                  </div>
                )}
              </div>

              <div className="text-xs text-muted-foreground">
                {isSavedOffline
                  ? "Đơn sẽ tự gửi lên hệ thống khi có mạng. Đừng xóa dữ liệu trình duyệt trước lúc đó."
                  : "Hóa đơn nhiệt K80 đã được gửi đến lệnh in của máy tính."}
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              className="flex-1 gap-1"
              onClick={() => completedOrder && printPosThermalReceipt(completedOrder)}
            >
              <IconPrinter className="h-4 w-4" /> In Lại Hóa Đơn
            </Button>
            <Button
              className="flex-1 gap-1"
              onClick={() => {
                setShowSuccessDialog(false);
                barcodeInputRef.current?.focus();
              }}
            >
              Bán Đơn Tiếp Theo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {pendingTransfer && (
        <ConfirmTransferDialog
          amount={pendingTransfer.receipt.total}
          onCancel={() => setPendingTransfer(null)}
          onConfirm={() => {
            const draft = pendingTransfer;
            setPendingTransfer(null);
            void saveOffline(draft);
          }}
        />
      )}

      {/* VietQR Payment Modal */}
      <VietQRDialog
        open={showQRDialog}
        onOpenChange={setShowQRDialog}
        orderCode={activeTab.clientOrderId ? toTransferCode(activeTab.clientOrderId) : ""}
        amount={grandTotal}
        onSuccess={() => {
          setCashGiven(grandTotal);
          toast.success("Đã ghi nhận thanh toán chuyển khoản thành công!");
          handleCheckout();
        }}
      />
    </div>
  );
}

