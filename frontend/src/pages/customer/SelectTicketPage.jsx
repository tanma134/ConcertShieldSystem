import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../../context/authContextValue";
import eventApi from "../../api/eventApi";
import queueApi from "../../api/queueApi";
import ticketApi from "../../api/ticketApi";
import "./SelectTicketPage.css";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import { useToast } from "../../components/ToastProvider";
import { getCustomerRefundWarning } from "../../utils/refundPolicy";

const ZONE_PALETTE = [
  "#d98f14",
  "#14a89a",
  "#a855f7",
  "#3b82f6",
  "#d63a3a",
  "#1eaa55",
  "#e8439c",
  "#78b014",
  "#1da8c8",
  "#e06a1a",
];

const formatPrice = (price) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(price) || 0);

const formatEventTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        timeZone: "Asia/Ho_Chi_Minh",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Time to be announced";

function parseShape(shapeJson) {
  try {
    if (shapeJson && typeof shapeJson === "object") return shapeJson;
    return JSON.parse(shapeJson || "{}");
  } catch {
    return {};
  }
}

function autoRectangle(index, total) {
  const cols = Math.min(4, Math.max(total, 1));
  const col = index % cols;
  const row = Math.floor(index / cols);
  const w = 90 / cols - 3;
  return { type: "rectangle", x: 5 + col * (90 / cols), y: 28 + row * 22, w, h: 16, rot: 0 };
}

function getZonePosition(shapeJson, index = 0, total = 1) {
  let shape = parseShape(shapeJson);

  // If no valid shape found in shapeJson, fallback to autoRectangle so zones don't pile up at (0, 0)
  const hasPolygon =
    shape?.type === "polygon" &&
    Array.isArray(shape.points) &&
    shape.points.length > 2;
  const hasRect =
    shape &&
    typeof shape.x === "number" &&
    typeof shape.y === "number" &&
    typeof shape.w === "number" &&
    typeof shape.h === "number";

  if (!hasPolygon && !hasRect) {
    shape = autoRectangle(index, total);
  }

  if (
    shape.type === "polygon" &&
    Array.isArray(shape.points) &&
    shape.points.length > 2
  ) {
    const xs = shape.points.map((point) => Number(point.x));
    const ys = shape.points.map((point) => Number(point.y));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(maxX - minX, 1);
    const height = Math.max(maxY - minY, 1);

    const points = shape.points
      .map((point) => {
        const x = ((Number(point.x) - minX) / width) * 100;
        const y = ((Number(point.y) - minY) / height) * 100;
        return `${x}% ${y}%`;
      })
      .join(", ");

    return {
      left: `${minX}%`,
      top: `${minY}%`,
      width: `${width}%`,
      height: `${height}%`,
      clipPath: `polygon(${points})`,
    };
  }

  const left = Math.max(0, Math.min(Number(shape.x) || 0, 99));
  const top = Math.max(0, Math.min(Number(shape.y) || 0, 99));
  const width = Math.max(1, Math.min(Number(shape.w) || 20, 100 - left));
  const height = Math.max(1, Math.min(Number(shape.h) || 16, 100 - top));

  return {
    left: `${left}%`,
    top: `${top}%`,
    width: `${width}%`,
    height: `${height}%`,
    transform: `rotate(${Number(shape.rot) || 0}deg)`,
  };
}

function getSeatCanvasMinimums(zones) {
  const minimumSeatPitch = 8;
  let minHeight = 520;

  zones.forEach((zone, index) => {
    const seats = zone.seats ?? [];
    if (seats.length === 0) return;

    const position = getZonePosition(zone.shapeJson, index, zones.length);
    const heightPercent = Number.parseFloat(position.height) || 16;
    const rows = Math.max(
      1,
      ...seats.map((seat) => Number(seat.yCoordinate) || 1)
    );

    minHeight = Math.max(
      minHeight,
      (rows * minimumSeatPitch) / ((78 * heightPercent) / 10000)
    );
  });

  return {
    minHeight: Math.ceil(minHeight),
  };
}

function unwrapResponse(response) {
  return response?.data?.data ?? response?.data;
}

export default function SelectTicketPage() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { isAuthenticated, isAdmin, isOrganizer, isStaff } = useAuth();

  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [availabilityError, setAvailabilityError] = useState("");

  const [bookedSeatIds, setBookedSeatIds] = useState([]);
  const [heldSeatIds, setHeldSeatIds] = useState([]);
  const [ticketQuantities, setTicketQuantities] = useState({});
  const [zoneQuantities, setZoneQuantities] = useState({});
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  const [seatDetails, setSeatDetails] = useState(null);
  const [seatMapZoom, setSeatMapZoom] = useState(1);
  const [zoneMapZoom, setZoneMapZoom] = useState(1);

  const [activeZone, setActiveZone] = useState(null);
  const [zoneDraftQuantity, setZoneDraftQuantity] = useState(0);
  const [isZoneModalOpen, setIsZoneModalOpen] = useState(false);
  const [isHolding, setIsHolding] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadEvent() {
      setLoading(true);
      setError("");
      setAvailabilityError("");
      setBookedSeatIds([]);
      setHeldSeatIds([]);

      try {
        const eventResponse = await eventApi.getById(eventId);
        const eventData = unwrapResponse(eventResponse);

        if (!eventData) {
          throw new Error("The event was not found.");
        }

        if (eventData.requiresVirtualQueue) {
          const queueToken = localStorage.getItem(`queue-token:${eventData.eventId}`);
          if (!queueToken) {
            navigate(`/events/${eventData.eventId}/queue`, { replace: true });
            return;
          }

          try {
            const queueResponse = await queueApi.getQueueStatus(eventData.eventId, queueToken);
            const queueStatus = unwrapResponse(queueResponse);
            const expiresAt = queueStatus?.admissionExpiresAt
              ? new Date(queueStatus.admissionExpiresAt).getTime()
              : 0;

            if (queueStatus?.status !== "ADMITTED" || expiresAt <= Date.now()) {
              navigate(`/events/${eventData.eventId}/queue`, { replace: true });
              return;
            }
          } catch (queueError) {
            if ([401, 403, 409].includes(queueError.response?.status)) {
              navigate(`/events/${eventData.eventId}/queue`, { replace: true });
              return;
            }
            throw queueError;
          }
        }

        if (cancelled) return;

        setEvent(eventData);
        setTicketQuantities({});
        setZoneQuantities({});
        setSelectedSeatIds([]);

        const seatingMode =
          eventData.seatingMode ||
          eventData.seatingChart?.seatingMode ||
          "GeneralAdmission";

        if (seatingMode === "ReservedSeating") {
          const allSeatIds = [
            ...new Set(
              (eventData.seatingChart?.zones ?? [])
                .flatMap((zone) => zone.seats ?? [])
                .map((seat) => Number(seat.seatId))
                .filter((seatId) => seatId > 0)
            ),
          ];

          if (allSeatIds.length > 0) {
            const [bookedResponse, heldResponse] = await Promise.all([
              ticketApi.getBookedSeatIds(eventData.eventId),
              ticketApi.getHeldSeatIds(eventData.eventId, allSeatIds),
            ]);

            const booked = unwrapResponse(bookedResponse);
            const held = unwrapResponse(heldResponse);

            if (!Array.isArray(booked) || !Array.isArray(held)) {
              throw new Error("Invalid seat availability response.");
            }

            if (!cancelled) {
              setBookedSeatIds(booked.map(Number));
              setHeldSeatIds(held.map(Number));
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err.response?.data?.message ||
            err.message ||
            "Could not load event details.";

          // Block seat selection until inventory availability finishes loading.
          setAvailabilityError(message);
          setError(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadEvent();

    return () => {
      cancelled = true;
    };
  }, [eventId, navigate]);

  const ticketTypes = event?.ticketTypes ?? [];
  const [refundNow] = useState(() => Date.now());
  const [salesNow, setSalesNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setSalesNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const refundWarning = getCustomerRefundWarning(event, refundNow);
  const zones = event?.seatingChart?.zones ?? [];
  const stageShape = parseShape(event?.seatingChart?.layoutJson)?.stageShape;
  const seatCanvasMinimums = useMemo(
    () => getSeatCanvasMinimums(zones),
    [zones]
  );
  const seatingMode =
    event?.seatingMode ||
    event?.seatingChart?.seatingMode ||
    "GeneralAdmission";

  const isStandingZones = seatingMode === "StandingZones";
  const isReservedSeating = seatingMode === "ReservedSeating";

  const maxPerAccount = Number(event?.maxTicketsPerAccount || 10);
  const minPerAccount = Number(event?.minTicketsPerAccount || 1);

  function getTicket(ticketTypeId) {
    return ticketTypes.find(
      (ticket) =>
        Number(ticket.ticketTypeId) === Number(ticketTypeId)
    );
  }

  function getTicketColor(ticketTypeId) {
    const ticket = getTicket(ticketTypeId);
    const paletteIndex =
      (Number(ticketTypeId) || 0) % ZONE_PALETTE.length;

    return ticket?.colorCode || ZONE_PALETTE[paletteIndex];
  }

  function getTicketSalesStatus(ticket) {
    if (!ticket) return { isOnSale: true };
    const now = salesNow;
    if (ticket.salesStartsAt) {
      const start = new Date(ticket.salesStartsAt).getTime();
      if (start > now) {
        const d = new Date(start);
        const pad = (n) => String(n).padStart(2, "0");
        const dateStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        return {
          isOnSale: false,
          isUpcoming: true,
          label: `Opens ${dateStr}`,
          fullLabel: `Opens at ${d.toLocaleString()}`,
        };
      }
    }
    if (ticket.salesEndsAt || event?.startsAt) {
      const end = ticket.salesEndsAt ? new Date(ticket.salesEndsAt).getTime()
        : new Date(event.startsAt).getTime() - 5 * 60 * 60 * 1000;
      if (end <= now) {
        return {
          isOnSale: false,
          isClosed: true,
          label: "Sales closed",
          fullLabel: "Sales closed",
        };
      }
    }
    return { isOnSale: true };
  }

  function getTicketAvailable(ticket) {
    return Math.max(
      0,
      Number(
        ticket?.availableQuantity ??
          Number(ticket?.quantity || 0) -
            Number(ticket?.soldQuantity || 0)
      )
    );
  }

  const selectedItems = useMemo(() => {
    if (!event) return [];

    if (isStandingZones) {
      return zones
        .map((zone) => {
          const ticket = ticketTypes.find(
            (item) =>
              Number(item.ticketTypeId) === Number(zone.ticketTypeId)
          );
          const quantity = Number(
            zoneQuantities[zone.seatZoneId] || 0
          );
          const price = Number(ticket?.effectivePrice ?? ticket?.price ?? 0);

          return {
            id: `zone-${zone.seatZoneId}`,
            ticketTypeId: Number(zone.ticketTypeId),
            ticketName: ticket?.typeName || zone.zoneName,
            name: zone.zoneName,
            quantity,
            price,
            total: quantity * price,
          };
        })
        .filter((item) => item.quantity > 0);
    }

    if (isReservedSeating) {
      const grouped = new Map();

      for (const zone of zones) {
        const seats = (zone.seats ?? []).filter((seat) =>
          selectedSeatIds.includes(Number(seat.seatId))
        );

        if (seats.length === 0) continue;

        const ticket = ticketTypes.find(
          (item) =>
            Number(item.ticketTypeId) === Number(zone.ticketTypeId)
        );
        const ticketTypeId = Number(zone.ticketTypeId);
        // Must use the same price the order will charge (EffectivePrice when a pricing
        // rule applies), or the reserved-seat total shown here differs from the invoice.
        const price = Number(ticket?.effectivePrice ?? ticket?.price ?? 0);
        const existing = grouped.get(ticketTypeId);

        if (existing) {
          existing.quantity += seats.length;
          existing.total = existing.quantity * existing.price;
          existing.seatIds.push(
            ...seats.map((seat) => Number(seat.seatId))
          );
        } else {
          grouped.set(ticketTypeId, {
            id: `ticket-${ticketTypeId}`,
            ticketTypeId,
            ticketName: ticket?.typeName || zone.zoneName,
            name: zone.zoneName,
            quantity: seats.length,
            price,
            total: seats.length * price,
            seatIds: seats.map((seat) => Number(seat.seatId)),
          });
        }
      }

      return [...grouped.values()];
    }

    return ticketTypes
      .map((ticket) => {
        const quantity = Number(
          ticketQuantities[ticket.ticketTypeId] || 0
        );
        const price = Number(ticket.effectivePrice ?? ticket.price ?? 0);

        return {
          id: `ticket-${ticket.ticketTypeId}`,
          ticketTypeId: Number(ticket.ticketTypeId),
          ticketName: ticket.typeName,
          name: ticket.typeName,
          quantity,
          price,
          total: quantity * price,
        };
      })
      .filter((item) => item.quantity > 0);
  }, [
    event,
    isStandingZones,
    isReservedSeating,
    zones,
    ticketTypes,
    zoneQuantities,
    selectedSeatIds,
    ticketQuantities,
  ]);

  const totalQuantity = selectedItems.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const totalAmount = selectedItems.reduce(
    (sum, item) => sum + item.total,
    0
  );

  function getZoneAvailable(zone) {
    const ticket = getTicket(zone.ticketTypeId);
    const zoneCapacity = Number(zone.capacity || Infinity);

    return Math.max(
      0,
      Math.min(zoneCapacity, getTicketAvailable(ticket))
    );
  }

  function getZoneMax(zone) {
    const ticket = getTicket(zone.ticketTypeId);
    const status = getTicketSalesStatus(ticket);
    if (!status.isOnSale) return 0;

    return Math.min(
      getZoneAvailable(zone),
      Number(ticket?.maxPerOrder || maxPerAccount),
      maxPerAccount
    );
  }

  function getTicketMax(ticket) {
    const status = getTicketSalesStatus(ticket);
    if (!status.isOnSale) return 0;

    return Math.min(
      getTicketAvailable(ticket),
      Number(ticket?.maxPerOrder || maxPerAccount),
      maxPerAccount
    );
  }

  function openZonePicker(zone) {
    const existingZoneId = Object.keys(zoneQuantities).find(
      (id) => Number(zoneQuantities[id]) > 0
    );

    if (
      existingZoneId &&
      Number(existingZoneId) !== Number(zone.seatZoneId)
    ) {
      toast.warning("Please select tickets from only one zone at a time.");
      return;
    }

    if (getZoneAvailable(zone) <= 0) return;

    setActiveZone(zone);
    setZoneDraftQuantity(Number(zoneQuantities[zone.seatZoneId] || 0));
    setIsZoneModalOpen(true);
  }

  function updateTicketQuantity(ticket, nextQuantity) {
    const currentOtherQuantity =
      totalQuantity -
      Number(ticketQuantities[ticket.ticketTypeId] || 0);

    const allowedForAccount = Math.max(
      0,
      maxPerAccount - currentOtherQuantity
    );

    const quantity = Math.max(
      0,
      Math.min(nextQuantity, getTicketMax(ticket), allowedForAccount)
    );

    setTicketQuantities((current) => ({
      ...current,
      [ticket.ticketTypeId]: quantity,
    }));
  }

  function updateZoneDraft(nextQuantity) {
    if (!activeZone) return;

    const quantity = Math.max(
      0,
      Math.min(nextQuantity, getZoneMax(activeZone), maxPerAccount)
    );

    setZoneDraftQuantity(quantity);
  }

  function toggleSeat(seat, zone) {
    const seatId = Number(seat.seatId);
    const unavailable =
      bookedSeatIds.includes(seatId) ||
      heldSeatIds.includes(seatId);

    if (availabilityError || unavailable || isHolding) return;

    const alreadySelected = selectedSeatIds.includes(seatId);

    if (alreadySelected) {
      setSelectedSeatIds((current) =>
        current.filter((id) => id !== seatId)
      );
      return;
    }

    const ticket = getTicket(zone.ticketTypeId);

    const selectedForType = zones
      .filter(
        (item) =>
          Number(item.ticketTypeId) === Number(zone.ticketTypeId)
      )
      .flatMap((item) => item.seats ?? [])
      .filter((item) =>
        selectedSeatIds.includes(Number(item.seatId))
      ).length;

    if (selectedForType >= getTicketMax(ticket)) {
      toast.warning(
        `The limit for ${ticket?.typeName || zone.zoneName} is ${getTicketMax(ticket)} ticket(s).`
      );
      return;
    }

    if (selectedSeatIds.length >= maxPerAccount) {
      toast.warning(
        `You can select up to ${maxPerAccount} ticket(s) per order.`
      );
      return;
    }

    setSelectedSeatIds((current) => [...current, seatId]);
  }

  function buildZoneItem(zone, quantity) {
    const ticket = getTicket(zone.ticketTypeId);
    // Same price the order charges, so the summary matches the invoice.
    const price = Number(ticket?.effectivePrice ?? ticket?.price ?? 0);

    return {
      id: `zone-${zone.seatZoneId}`,
      ticketTypeId: Number(zone.ticketTypeId),
      ticketName: ticket?.typeName || zone.zoneName,
      name: zone.zoneName,
      quantity,
      price,
      total: quantity * price,
    };
  }

  async function handleContinue(zoneOverride = null) {
    if (isAuthenticated && (isAdmin || isOrganizer || isStaff)) {
      toast.error(
        "Access Denied: Ticket purchasing is reserved for Customer accounts only. Please sign in with a Customer account."
      );
      return;
    }

    let items = selectedItems;

    if (zoneOverride) {
      items =
        zoneOverride.quantity > 0
          ? [buildZoneItem(zoneOverride.zone, zoneOverride.quantity)]
          : [];
    }

    const quantity = items.reduce(
      (sum, item) => sum + item.quantity,
      0
    );

    if (quantity < minPerAccount) {
      toast.error(`Please select at least ${minPerAccount} ticket(s).`);
      return;
    }

    if (quantity > maxPerAccount) {
      toast.error(`You can select up to ${maxPerAccount} ticket(s).`);
      return;
    }

    if (isReservedSeating && availabilityError) {
      toast.error(availabilityError);
      return;
    }

    const ticketsByType = new Map();

    for (const item of items) {
      const id = Number(item.ticketTypeId);
      ticketsByType.set(
        id,
        (ticketsByType.get(id) || 0) + item.quantity
      );
    }

    const payload = {
      eventId: Number(event.eventId),
      tickets: [...ticketsByType.entries()].map(
        ([ticketTypeId, ticketQuantity]) => ({
          ticketTypeId,
          quantity: ticketQuantity,
        })
      ),
      seatIds: isReservedSeating ? selectedSeatIds : [],
    };

    setIsHolding(true);

    try {
      const queueToken = localStorage.getItem(`queue-token:${payload.eventId}`);
      const response = await ticketApi.createHoldSession(payload, queueToken);

      const holdId = response.data?.data?.holdId;

      if (typeof holdId !== "string" || !holdId.trim()) {
        console.error("Unexpected create-hold response:", response.data);
        throw new Error("Hold API did not return a valid holdId.");
      }

      toast.success("Seats reserved successfully. Enter attendee details to continue.");
      navigate(`/checkout/question-form/${encodeURIComponent(holdId)}`);
    } catch (err) {
      if (err.response?.status === 403) {
        toast.error(
          "Access Denied: Ticket purchasing is reserved for Customer accounts only. Please sign in with a Customer account."
        );
        return;
      }

      const body = err.response?.data;

      if (body?.code === "QUEUE_ADMISSION_REQUIRED") {
        toast.error(body.message || "Please pass the virtual queue before buying tickets.");
        navigate(`/events/${payload.eventId}/queue`);
        return;
      }

      // The API sends a machine-readable code for risk / eKYC rejections.
      // Send the customer to the page where they can fix the cause instead of
      // leaving them on a seat picker they cannot complete.
      if (body?.code === "EKYC_REQUIRED") {
        toast.error(body.message || "Please complete identity verification before booking.");
        navigate("/kyc");
        return;
      }

      const message =
        typeof body === "string"
          ? body
          : body?.message ||
            body?.Message ||
            err.message ||
            "Could not reserve the selected tickets.";

      toast.error(message);
    } finally {
      setIsHolding(false);
    }
  }

  function confirmZoneSelection() {
    if (!activeZone) return;

    const quantity = zoneDraftQuantity;

    setZoneQuantities((current) => ({
      ...current,
      [activeZone.seatZoneId]: quantity,
    }));

    setIsZoneModalOpen(false);
    handleContinue({ zone: activeZone, quantity });
  }

  if (loading) {
    return (
      <main className="ticket-loading-page" aria-live="polite">
        <span className="app-loading-spinner" role="status" aria-label="Loading" />
      </main>
    );
  }

  if (error) {
    return <div className="tb-error">{error}</div>;
  }

  if (!event) {
    return <div className="tb-error">Event not found.</div>;
  }

  return (
    <>
    <Header />
    <div className="tb-select-ticket-page">
      <div className="tb-container tb-select-layout">
        <main className="tb-col-7">
          <div className="tb-section-header">
            <h2 className="tb-section-title">
              {isStandingZones
                ? "Choose a zone"
                : isReservedSeating
                  ? "Choose your seats"
                  : "Choose ticket types"}
            </h2>

            {isReservedSeating && (
              <div className="tb-seat-legend" aria-label="Seat legend">
                <span>
                  <i className="tb-legend-dot is-available" />
                  Available
                </span>
                <span>
                  <i className="tb-legend-dot is-selected" />
                  Selected
                </span>
                <span>
                  <i className="tb-legend-dot is-held" />
                  On hold
                </span>
                <span>
                  <i className="tb-legend-dot is-sold" />
                  Sold
                </span>
              </div>
            )}
          </div>

          {availabilityError && isReservedSeating && (
            <div className="tb-availability-error">
              Seat availability could not be verified. Please refresh and try
              again.
            </div>
          )}

          {isStandingZones && (
            <>
              <div className="tb-zone-map-wrapper">
                <div className="tb-zone-map-controls" aria-label="Zone map zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoneMapZoom <= 0.5}
                    onClick={() => setZoneMapZoom((zoom) => Math.max(0.5, Number((zoom - 0.25).toFixed(2))))}
                  >
                    -
                  </button>
                  <button
                    type="button"
                    className="tb-zone-map-zoom-level"
                    aria-label="Reset zone map zoom"
                    onClick={() => setZoneMapZoom(1)}
                  >
                    {Math.round(zoneMapZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoneMapZoom >= 2.5}
                    onClick={() => setZoneMapZoom((zoom) => Math.min(2.5, Number((zoom + 0.25).toFixed(2))))}
                  >
                    +
                  </button>
                </div>
                <div className={`tb-zone-map${zoneMapZoom > 1 ? " is-zoomed" : ""}`}>
                  <div
                    className="tb-zone-map-scene"
                    style={{
                      width: `${zoneMapZoom * 100}%`,
                      height: `${zoneMapZoom * 100}%`,
                    }}
                  >
                  {stageShape?.stageType === "t-stage" ? (
                    <div className="tb-map-stage tb-map-stage-custom" style={{ left: `${stageShape.x}%`, top: `${stageShape.y}%`, width: `${stageShape.w}%`, height: `${stageShape.h}%`, transform: `rotate(${Number(stageShape.rot) || 0}deg)` }}>
                      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 H100 V44 H59 V80 H72 V100 H28 V80 H41 V44 H0 Z" fill="#e9dff5" stroke="#a855f7" strokeWidth="0.7" /></svg>
                      <span className="tb-map-stage-main">STAGE<br />(MAIN STAGE)</span>
                      <span className="tb-map-stage-runway">RUNWAY</span>
                      <span className="tb-map-stage-end">STAGE B</span>
                    </div>
                  ) : <div className="tb-map-stage" style={stageShape ? { left: `${stageShape.x}%`, top: `${stageShape.y}%`, width: `${stageShape.w}%`, height: `${stageShape.h}%`, transform: `rotate(${Number(stageShape.rot) || 0}deg)` } : undefined}>STAGE</div>}

                  {zones.map((zone, index) => {
                    const ticket = getTicket(zone.ticketTypeId);
                    const color = getTicketColor(zone.ticketTypeId);
                    const salesStatus = getTicketSalesStatus(ticket);
                    const notOnSale = !salesStatus.isOnSale;
                    const availableTickets = getZoneAvailable(zone);
                    const soldOut = availableTickets <= 0;
                    const quantity = Number(
                      zoneQuantities[zone.seatZoneId] || 0
                    );

                    return (
                      <button
                        type="button"
                        key={zone.seatZoneId}
                        className={`tb-zone ${
                          quantity > 0 ? "tb-zone-selected" : ""
                        } ${soldOut ? "tb-zone-sold-out" : ""} ${notOnSale ? "tb-zone-locked" : ""}`}
                        style={{
                          ...getZonePosition(zone.shapeJson, index, zones.length),
                          "--zone-color": soldOut || notOnSale ? "var(--tb-border-strong)" : color,
                        }}
                        disabled={soldOut || notOnSale}
                        title={notOnSale ? `${zone.zoneName} (${salesStatus.fullLabel})` : undefined}
                        onClick={() => openZonePicker(zone)}
                      >
                        <span className="tb-zone-remaining">
                          {availableTickets} {availableTickets === 1 ? "ticket" : "tickets"} left
                        </span>
                      </button>
                    );
                  })}
                  </div>
                </div>
              </div>

              <p className="tb-hint-text">
                Select tickets from one zone at a time.
              </p>
            </>
          )}

          {isReservedSeating && (
            <>
            <div className="tb-seat-map-wrapper">
            <div className="tb-seat-map-controls" aria-label="Seat map zoom controls">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={seatMapZoom <= 0.5}
                onClick={() => setSeatMapZoom((zoom) => Math.max(0.5, Number((zoom - 0.25).toFixed(2))))}
              >
                -
              </button>
              <button
                type="button"
                className="tb-seat-map-zoom-level"
                aria-label="Reset seat map zoom"
                onClick={() => setSeatMapZoom(1)}
              >
                {Math.round(seatMapZoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={seatMapZoom >= 2.5}
                onClick={() => setSeatMapZoom((zoom) => Math.min(2.5, Number((zoom + 0.25).toFixed(2))))}
              >
                +
              </button>
            </div>
            <div className={`tb-seat-map${seatMapZoom > 1 ? " is-zoomed" : ""}`}>
              <div
                className="tb-seat-canvas"
                style={{
                  width: `${seatMapZoom * 100}%`,
                  minHeight: `${seatCanvasMinimums.minHeight * seatMapZoom}px`,
                }}
              >
                <div className="tb-seat-stage">STAGE</div>

                {zones.map((zone, index) => {
                  const color = getTicketColor(zone.ticketTypeId);
                  const seats = zone.seats ?? [];
                  const columns = Math.max(
                    1,
                    ...seats.map((seat) =>
                      Number(seat.xCoordinate || 1)
                    )
                  );
                  const rows = Math.max(
                    1,
                    ...seats.map((seat) =>
                      Number(seat.yCoordinate || 1)
                    )
                  );
                  const columnCoordinates = [...new Set(
                    seats.map((seat) => Number(seat.xCoordinate) || 1)
                  )].sort((a, b) => a - b);
                  const rowLabels = [...new Map(
                    seats.map((seat) => [
                      Number(seat.yCoordinate) || 1,
                      seat.rowLabel || String(Number(seat.yCoordinate) || 1),
                    ])
                  ).entries()].sort(([rowA], [rowB]) => rowA - rowB);
                  const zonePosition = getZonePosition(
                    zone.shapeJson,
                    index,
                    zones.length
                  );
                  const originalTop = Number.parseFloat(zonePosition.top) || 0;

                  return (
                    <section
                      key={zone.seatZoneId}
                      className="tb-seat-zone"
                      style={{
                        ...zonePosition,
                        top: `${Math.min(originalTop, Math.max(22, originalTop - 8))}%`,
                        "--zone-color": color,
                        "--seat-columns": columns,
                        "--seat-rows": rows,
                      }}
                    >
                      <div className="tb-seat-zone-title" aria-hidden="true" />

                      <div
                        className="tb-seat-grid"
                      >
                        {columnCoordinates.map((column) => (
                          <span
                            key={`${zone.seatZoneId}-column-${column}`}
                            className="tb-seat-coordinate-label is-column"
                            style={{
                              left: `${1.5 + ((column - 0.5) * 97) / columns}%`,
                            }}
                            aria-hidden="true"
                          >
                            {column}
                          </span>
                        ))}
                        {rowLabels.map(([row, label]) => (
                          <span
                            key={`${zone.seatZoneId}-row-${row}`}
                            className="tb-seat-coordinate-label is-row"
                            style={{
                              top: `${20 + ((row - 0.5) * 78) / rows}%`,
                            }}
                            aria-hidden="true"
                          >
                            {label}
                          </span>
                        ))}
                        {seats.map((seat) => {
                          const seatId = Number(seat.seatId);
                          const sold = bookedSeatIds.includes(seatId);
                          const held = heldSeatIds.includes(seatId);
                          const selected =
                            selectedSeatIds.includes(seatId);
                          const zoneTicket = getTicket(zone.ticketTypeId);
                          const zoneSalesStatus = getTicketSalesStatus(zoneTicket);
                          const notOnSale = !zoneSalesStatus.isOnSale;

                          const statusClass = sold
                            ? "is-sold"
                            : held
                              ? "is-held"
                              : selected
                                ? "is-selected"
                                : notOnSale
                                  ? "is-locked"
                                  : "is-available";

                          const statusText = sold
                            ? "sold"
                            : held
                              ? "on hold"
                              : selected
                                ? "selected"
                                : notOnSale
                                  ? zoneSalesStatus.label
                                  : "available";

                          return (
                            <button
                              type="button"
                              key={seatId}
                              className={`tb-seat-dot ${statusClass}`}
                              style={{
                                left: `${1.5 + (((Number(seat.xCoordinate) || 1) - 0.5) * 97) / columns}%`,
                                top: `${20 + (((Number(seat.yCoordinate) || 1) - 0.5) * 78) / rows}%`,
                                "--zone-color": color,
                              }}
                              title={`Row ${seat.rowLabel}, Seat ${seat.seatNumber} - ${statusText}`}
                              aria-label={`Row ${seat.rowLabel}, Seat ${seat.seatNumber}, ${statusText}`}
                              disabled={
                                sold ||
                                held ||
                                notOnSale ||
                                Boolean(availabilityError) ||
                                isHolding
                              }
                              onClick={() => toggleSeat(seat, zone)}
                            />
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
            </div>
            </>
          )}

          {!isStandingZones && !isReservedSeating && (
            <div className="tb-ticket-list">
              {ticketTypes.map((ticket) => {
                const quantity = Number(
                  ticketQuantities[ticket.ticketTypeId] || 0
                );
                const salesStatus = getTicketSalesStatus(ticket);
                const notOnSale = !salesStatus.isOnSale;
                const available = getTicketAvailable(ticket);
                const max = getTicketMax(ticket);

                return (
                  <div className={`tb-ticket-row ${notOnSale ? "is-not-on-sale" : ""}`} key={ticket.ticketTypeId}>
                    <div className="tb-ticket-info">
                      <div className="tb-ticket-name">{ticket.typeName}</div>
                      {notOnSale ? (
                        <div className="tb-ticket-avail" style={{ color: salesStatus.isUpcoming ? "var(--tb-warning)" : "var(--tb-danger)", fontWeight: 600 }}>
                          {salesStatus.label}
                        </div>
                      ) : (
                        <div className="tb-ticket-avail">
                          {available} ticket(s) available
                        </div>
                      )}
                    </div>

                    <div className="tb-ticket-price">
                      {formatPrice(ticket.effectivePrice ?? ticket.price)}
                    </div>

                    <div className="tb-qty-control">
                      <button
                        type="button"
                        onClick={() =>
                          updateTicketQuantity(ticket, quantity - 1)
                        }
                        disabled={notOnSale || quantity <= 0}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="0"
                        max={max}
                        value={quantity}
                        disabled={notOnSale}
                        onChange={(e) =>
                          updateTicketQuantity(
                            ticket,
                            Number(e.target.value) || 0
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateTicketQuantity(ticket, quantity + 1)
                        }
                        disabled={notOnSale || quantity >= max}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>

        <aside className="tb-col-3">
          <section className="tb-sidebar-card tb-event-info">
            <h3 className="tb-card-title">Event information</h3>
            <div className="tb-event-name">{event.title}</div>
            <div className="tb-meta-item">
              {formatEventTime(event.startsAt)}
            </div>
            <div className="tb-meta-item">
              {[event.locationName, event.city].filter(Boolean).join(", ") ||
                "Location to be announced"}
            </div>
            <div className="tb-meta-item">

              Maximum {maxPerAccount} ticket(s) per order
            </div>
            {refundWarning && (
              <div
                style={{
                  marginTop: "12px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "var(--tb-warning-soft)",
                  border: "1px solid var(--tb-warning)",
                  color: "var(--tb-warning)",
                  fontSize: "12px",
                  lineHeight: 1.4,
                }}
              >
                <strong>Refund policy warning:</strong>
                <p style={{ margin: "4px 0 0 0" }}>
                  {refundWarning}
                </p>
              </div>
            )}
          </section>

          {zones.length > 0 && (
            <section className="tb-sidebar-card">
              <h3 className="tb-card-title">
                {isStandingZones ? "Zones and prices" : "Ticket types"}
              </h3>

              {zones.map((zone) => (
                <div className="tb-price-row" key={zone.seatZoneId}>
                  <span className="tb-price-name">
                    <i
                      className="tb-zone-color-dot"
                      style={{
                        background: getTicketColor(zone.ticketTypeId),
                      }}
                    />
                    {zone.zoneName}
                  </span>
                  <span className="tb-price-value">
                    {formatPrice(getTicket(zone.ticketTypeId)?.effectivePrice ?? getTicket(zone.ticketTypeId)?.price)}
                  </span>
                </div>
              ))}
            </section>
          )}

          <section className="tb-sidebar-card tb-order-summary">
            <h3 className="tb-card-title">
              Your selection ({totalQuantity})
            </h3>

            {selectedItems.length === 0 ? (
              <p className="tb-empty-msg">No tickets selected yet.</p>
            ) : (
              <div className="tb-selected-list">
                {selectedItems.map((item) => (
                  <div className="tb-selected-row" key={item.id}>
                    <div>
                      {item.name}
                      <span className="tb-badge">×{item.quantity}</span>

                      {item.seatIds?.length > 0 && (
                        <div className="tb-seat-summary">
                          {item.seatIds.map((id) => {
                            const zone = zones.find((candidate) =>
                              (candidate.seats ?? []).some(
                                (entry) => Number(entry.seatId) === Number(id)
                              )
                            );
                            const seat = zone?.seats?.find(
                              (entry) => Number(entry.seatId) === Number(id)
                            );

                            return (
                              <div className="tb-seat-summary-item" key={id}>
                                <span>
                                  {seat
                                    ? `${zone.zoneName} · Row ${seat.rowLabel}, Seat ${seat.seatNumber}`
                                    : `Seat ${id}`}
                                </span>
                                {seat && (
                                  <button
                                    type="button"
                                    className="tb-seat-details-trigger"
                                    onClick={() =>
                                      setSeatDetails({ seat, zone })
                                    }
                                  >
                                    Details
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="tb-row-total">
                      {formatPrice(item.total)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="tb-grand-total">
              <span>Total</span>
              <span className="tb-total-amount">
                {formatPrice(totalAmount)}
              </span>
            </div>

            <button
              type="button"
              className="tb-btn-continue"
              onClick={() => handleContinue()}
              disabled={
                totalQuantity === 0 ||
                isHolding ||
                (isReservedSeating && Boolean(availabilityError))
              }
            >
              {isHolding ? <span className="app-loading-spinner" role="status" aria-label="Loading" /> : "Continue"}
            </button>
          </section>
        </aside>
      </div>

      {isZoneModalOpen && activeZone && (
        <div
          className="tb-modal-overlay"
          onMouseDown={() => setIsZoneModalOpen(false)}
        >
          <div
            className="tb-modal-content"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="tb-modal-header">
              <h3>{activeZone.zoneName}</h3>
              <span className="tb-modal-price">
                {formatPrice(getTicket(activeZone.ticketTypeId)?.effectivePrice ?? getTicket(activeZone.ticketTypeId)?.price)} / ticket
              </span>
            </div>

            <p className="tb-zone-modal-availability">
              {getZoneAvailable(activeZone)} ticket(s) available
            </p>

            <div className="tb-modal-qty">
              <button
                type="button"
                onClick={() => updateZoneDraft(zoneDraftQuantity - 1)}
                disabled={zoneDraftQuantity <= 0}
              >
                −
              </button>
              <input
                type="number"
                min="0"
                max={getZoneMax(activeZone)}
                value={zoneDraftQuantity}
                onChange={(e) =>
                  updateZoneDraft(Number(e.target.value) || 0)
                }
              />
              <button
                type="button"
                onClick={() => updateZoneDraft(zoneDraftQuantity + 1)}
                disabled={zoneDraftQuantity >= getZoneMax(activeZone)}
              >
                +
              </button>
            </div>

            <p className="tb-zone-modal-limit">
              Maximum {getZoneMax(activeZone)} ticket(s) for this zone.
            </p>

            <div className="tb-modal-actions">
              <button
                type="button"
                className="tb-btn-outline"
                onClick={() => setIsZoneModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tb-btn-primary"
                disabled={zoneDraftQuantity <= 0 || isHolding}
                onClick={confirmZoneSelection}
              >
                {isHolding ? <span className="app-loading-spinner" role="status" aria-label="Loading" /> : "Continue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {seatDetails && (
        <div
          className="tb-seat-details-backdrop"
          onMouseDown={() => setSeatDetails(null)}
        >
          <section
            className="tb-seat-details-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tb-seat-details-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="tb-seat-details-close"
              aria-label="Close seat details"
              onClick={() => setSeatDetails(null)}
            >
              ×
            </button>

            <p className="tb-seat-details-eyebrow">SEAT INFORMATION</p>
            <h2 id="tb-seat-details-title">
              {seatDetails.zone.zoneName}
            </h2>

            <dl className="tb-seat-details-list">
              <div>
                <dt>Row</dt>
                <dd>{seatDetails.seat.rowLabel || "-"}</dd>
              </div>
              <div>
                <dt>Seat</dt>
                <dd>{seatDetails.seat.seatNumber || "-"}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  {bookedSeatIds.includes(Number(seatDetails.seat.seatId))
                    ? "Sold"
                    : heldSeatIds.includes(Number(seatDetails.seat.seatId))
                      ? "On hold"
                      : selectedSeatIds.includes(Number(seatDetails.seat.seatId))
                        ? "Selected"
                        : "Available"}
                </dd>
              </div>
              <div>
                <dt>Ticket type</dt>
                <dd>
                  {seatDetails.zone.ticketTypeName ||
                    getTicket(seatDetails.zone.ticketTypeId)?.typeName ||
                    "-"}
                </dd>
              </div>
              <div>
                <dt>Price</dt>
                <dd>
                  {formatPrice(
                    seatDetails.zone.price ??
                      getTicket(seatDetails.zone.ticketTypeId)?.effectivePrice ??
                      getTicket(seatDetails.zone.ticketTypeId)?.price
                  )}
                </dd>
              </div>
            </dl>

            {(seatDetails.zone.ticketTypeDescription ||
              getTicket(seatDetails.zone.ticketTypeId)?.description) && (
              <p className="tb-seat-details-description">
                {seatDetails.zone.ticketTypeDescription ||
                  getTicket(seatDetails.zone.ticketTypeId)?.description}
              </p>
            )}

            <button
              type="button"
              className="tb-seat-details-done"
              onClick={() => setSeatDetails(null)}
            >
              Close
            </button>
          </section>
        </div>
      )}
    </div>
    <Footer />
  </>
  );
}
