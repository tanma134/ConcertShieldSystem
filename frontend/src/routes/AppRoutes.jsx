import { Routes, Route, Navigate } from "react-router-dom";
import RegisterPage from "../pages/RegisterPage";
import VerifyEmailPage from "../pages/VerifyEmailPage";
import LoginPage from "../pages/LoginPage";
import ForgotPasswordPage from "../pages/ForgotPasswordPage";
import VerifyResetOtpPage from "../pages/VerifyResetOtpPage";
import ResetPasswordPage from "../pages/ResetPasswordPage";
import HomePage from "../pages/HomePage";
import EventsListPage from "../pages/EventsListPage";
import EventDetailPage from "../pages/EventDetailPage";
import MyConcertsPage from "../pages/organizer/MyConcertsPage";
import OrganizerDashboardPage from "../pages/organizer/OrganizerDashboardPage";
import CreateEventWizard from "../pages/organizer/CreateEventWizard";
import AdminEventsPage from "../pages/admin/AdminEventsPage";
import AdminAllEventsPage from "../pages/admin/AdminAllEventsPage";
import AdminEventDetailPage from "../pages/admin/AdminEventDetailPage";
import ProtectedRoute from "./ProtectedRoute";
import AdminLoginPage from "../pages/AdminLoginPage";
import AdminDashboardPage from "../pages/admin/AdminDashboardPage";
import AdminRoute from "./AdminRoute";
import StaffRoute from "./StaffRoute";
import OrganizerRequestsAdminPage from "../pages/admin/OrganizerRequestsAdminPage";
import ReviewManagementPage from "../pages/admin/ReviewManagementPage";
import UserManagementPage from "../pages/admin/UserManagementPage";
import RoleManagementPage from "../pages/admin/RoleManagementPage";
import RequestOrganizerPage from "../pages/RequestOrganizerPage";
import KycPage from "../pages/KycPage";
import MyProfilePage from "../pages/MyProfilePage";
import EditProfilePage from "../pages/EditProfilePage";
import WishlistManagementPage from "../pages/admin/WishlistManagementPage";
import EventConfigurationPage from "../pages/organizer/EventConfigurationPage";
import AdminSeatingTemplatesPage from "../pages/admin/AdminSeatingTemplatesPage";
import VoucherManagementPage from "../pages/admin/VoucherManagementPage";
import NotificationCenterPage from "../pages/NotificationCenterPage";
import SelectTicketPage from "../pages/customer/SelectTicketPage";
import QuestionFormPage from "../pages/customer/QuestionFormPage";
import PaymentInfoPage from "../pages/customer/PaymentInfoPage";
import PaymentResult from "../pages/customer/PaymentResult";
import KycConsentAdminPage from "../pages/admin/KycConsentAdminPage";
import KycDeletionAdminPage from "../pages/admin/KycDeletionAdminPage";
import KycImagesAdminPage from "../pages/admin/KycImagesAdminPage";
import KycSettingsAdminPage from "../pages/admin/KycSettingsAdminPage";
import KycAccessLogAdminPage from "../pages/admin/KycAccessLogAdminPage";
import AuditLogAdminPage from "../pages/admin/AuditLogAdminPage";
import ChangePasswordPage from "../pages/ChangePasswordPage";
import FraudAlertDashboardPage from "../pages/admin/FraudAlertDashboardPage";
import FraudAlertDetailPage from "../pages/admin/FraudAlertDetailPage";
import RiskDecisionDetailPage from "../pages/admin/RiskDecisionDetailPage";
import AppealAdminListPage from "../pages/admin/AppealAdminListPage";
import RiskBlocksPage from "../pages/admin/RiskBlocksPage";
import FraudCaseListPage from "../pages/admin/FraudCaseListPage";
import RiskPolicyPage from "../pages/admin/RiskPolicyPage";
import AppealReviewPage from "../pages/admin/AppealReviewPage";
import SubmitAppealPage from "../pages/SubmitAppealPage";
import MyTicketsPage from "../pages/customer/MyTicketsPage";
import TicketDetailsPage from "../pages/customer/TicketDetailsPage";
import MyOrdersPage from "../pages/customer/MyOrdersPage";
import OrderDetailsPage from "../pages/customer/OrderDetailsPage";
import RevenueDashboardPage from "../pages/organizer/RevenueDashboardPage";
import CheckinManagementPage from "../pages/organizer/CheckinManagementPage";
import OrganizerStaffPage from "../pages/organizer/OrganizerStaffPage";
import TicketReturnReviewPage from "../pages/admin/TicketReturnReviewPage";
import RefundReconciliationPage from "../pages/admin/RefundReconciliationPage";
import EventGovernancePage from "../pages/organizer/EventGovernancePage";
import ChangeRequestsPage from "../pages/admin/ChangeRequestsPage";
import VirtualQueuePage from "../pages/VirtualQueuePage";
import TicketPlaceholderPage from "../pages/TicketPlaceholderPage";
import QueueManagementPage from "../pages/admin/QueueManagementPage";
import QueueAbuseAlertsPage from "../pages/admin/QueueAbuseAlertsPage";
import QueueAbuseAlertDetailPage from "../pages/admin/QueueAbuseAlertDetailPage";

// -- from feature/scandynamicQRtitket ---
import TicketGovernancePage from "../pages/admin/TicketGovernancePage";
import SystemPoliciesPage from "../pages/admin/SystemPoliciesPage";
import RealtimeCheckinMonitorPage from "../pages/organizer/RealtimeCheckinMonitorPage";
import ViewGateAssignmentPage from "../pages/staff/ViewGateAssignmentPage";
import StaffCheckinTerminalPage from "../pages/staff/StaffCheckinTerminalPage";

// -- from develop ---
import IncidentListPage from "../pages/staff/IncidentListPage";
import IncidentReportPage from "../pages/staff/IncidentReportPage";
import IncidentDetailPage from "../pages/staff/IncidentDetailPage";
import CheckinScanTerminalPage from "../pages/staff/CheckinScanTerminalPage";
import SupportCaseListPage from "../pages/support/SupportCaseListPage";
import SupportCaseCreatePage from "../pages/support/SupportCaseCreatePage";
import SupportCaseDetailPage from "../pages/support/SupportCaseDetailPage";
import PaymentReconciliationExceptionsPage from "../pages/admin/PaymentReconciliationExceptionsPage";
import TicketStatusHistoryPage from "../pages/admin/TicketStatusHistoryPage";
import AdminTicketsPage from "../pages/admin/AdminTicketsPage";
import AdminTicketDetailPage from "../pages/admin/AdminTicketDetailPage";
import FailedTransactionQueuePage from "../pages/admin/FailedTransactionQueuePage";
import TicketIssuanceRecoveryQueuePage from "../pages/admin/TicketIssuanceRecoveryQueuePage";
import TicketDisputeListPage from "../pages/admin/TicketDisputeListPage";
import TicketDisputeDetailPage from "../pages/admin/TicketDisputeDetailPage";
import NotFoundPage from "../pages/NotFoundPage";
import UnauthorizedPage from "../pages/UnauthorizedPage";
import ConcertOrderListPage from "../pages/organizer/ConcertOrderListPage";

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/organizer/events/:id/compliance" element={<ProtectedRoute organizerOnly><EventGovernancePage /></ProtectedRoute>} />
      <Route path="/organizer/events/:id/changes" element={<ProtectedRoute organizerOnly><EventGovernancePage /></ProtectedRoute>} />
      <Route path="/admin/change-requests" element={<ProtectedRoute adminOnly><ChangeRequestsPage /></ProtectedRoute>} />
      <Route path="/admin/events/:id/governance" element={<ProtectedRoute adminOnly><EventGovernancePage admin /></ProtectedRoute>} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/verify-reset-otp" element={<VerifyResetOtpPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Home page and event detail are public, just like the real Ticketbox -
          the matching EventAPI endpoints are all [AllowAnonymous]. */}
      <Route path="/" element={<HomePage />} />
      <Route path="/events" element={<EventsListPage />} />
      <Route path="/events/:slug" element={<EventDetailPage />} />
      <Route path="/events/:eventId/queue" element={<ProtectedRoute><VirtualQueuePage /></ProtectedRoute>} />
      <Route path="/events/:eventId/tickets" element={<ProtectedRoute><TicketPlaceholderPage /></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><MyProfilePage /></ProtectedRoute>} />
      <Route path="/profile/edit" element={<ProtectedRoute><EditProfilePage /></ProtectedRoute>} />
      <Route path="/profile/change-password" element={<ProtectedRoute><ChangePasswordPage /></ProtectedRoute>} />

      <Route path="/events/:eventId/select-tickets" element={<SelectTicketPage />} />
      <Route
        path="/checkout/question-form/:holdId"
        element={
          <ProtectedRoute customerOnly>
            <QuestionFormPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/checkout/payment-info/:holdId"
        element={
          <ProtectedRoute customerOnly>
            <PaymentInfoPage />
          </ProtectedRoute>
        }
      />
      <Route path="/payment/result" element={<PaymentResult />} />

      <Route
        path="/my-tickets"
        element={
          <ProtectedRoute customerOnly>
            <MyTicketsPage />
          </ProtectedRoute>
        }
      />
      <Route path="/my_tickets" element={<Navigate to="/my-tickets" replace />} />
      <Route path="/my%20tickets" element={<Navigate to="/my-tickets" replace />} />
      <Route path="/tickets" element={<Navigate to="/my-tickets" replace />} />

      <Route
        path="/my-tickets/:ticketId"
        element={
          <ProtectedRoute customerOnly>
            <TicketDetailsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/my_tickets/:ticketId"
        element={
          <ProtectedRoute customerOnly>
            <TicketDetailsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/my%20tickets/:ticketId"
        element={
          <ProtectedRoute customerOnly>
            <TicketDetailsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/tickets/:ticketId"
        element={
          <ProtectedRoute customerOnly>
            <TicketDetailsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/my-orders"
        element={
          <ProtectedRoute>
            <MyOrdersPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/my-orders/:orderId"
        element={
          <ProtectedRoute>
            <OrderDetailsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/payment-reconciliation"
        element={
          <ProtectedRoute adminOnly>
            <PaymentReconciliationExceptionsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/ticket-issuance-recovery"
        element={
          <ProtectedRoute adminOnly>
            <TicketIssuanceRecoveryQueuePage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/ticket-status-history"
        element={
          <StaffRoute>
            <TicketStatusHistoryPage />
          </StaffRoute>
        }
      />
      <Route
        path="/staff/ticket-status-history"
        element={
          <ProtectedRoute staffOnly>
            <TicketStatusHistoryPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/failed-transaction-queue"
        element={
          <ProtectedRoute adminOnly>
            <FailedTransactionQueuePage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/ticket-disputes"
        element={
          <AdminRoute>
            <TicketDisputeListPage />
          </AdminRoute>
        }
      />

      <Route
        path="/admin/ticket-disputes/:id"
        element={
          <AdminRoute>
            <TicketDisputeDetailPage />
          </AdminRoute>
        }
      />

      <Route
        path="/organizer/events/:id/orders"
        element={
          <ProtectedRoute organizerOnly>
            <ConcertOrderListPage />
          </ProtectedRoute>
        }
      />

      {/* return review (Staff/Admin) */}
      <Route path="/staff/returns" element={<ProtectedRoute staffOnly><TicketReturnReviewPage /></ProtectedRoute>} />
      <Route path="/admin/returns" element={<ProtectedRoute adminOnly><TicketReturnReviewPage /></ProtectedRoute>} />
      {/* 3.16.22 Refund Reconciliation Report */}
      <Route path="/admin/refund-reconciliation" element={<ProtectedRoute adminOnly><RefundReconciliationPage /></ProtectedRoute>} />

      {/* Gate Check-in & Re-entry Terminal.
          NOTE: /staff/checkin/:eventId (StaffCheckinTerminalPage) is declared in the
          "Staff Check-in & Gate Assignment" block below. */}
      <Route path="/staff/checkin" element={<ProtectedRoute staffOnly><StaffCheckinTerminalPage /></ProtectedRoute>} />
      <Route path="/admin/checkin" element={<AdminRoute><CheckinScanTerminalPage /></AdminRoute>} />

      {/* On-site Incident Management ( - ) */}
      <Route path="/staff/incidents" element={<ProtectedRoute staffOnly><IncidentListPage /></ProtectedRoute>} />
      <Route path="/staff/incidents/new" element={<ProtectedRoute staffOnly><IncidentReportPage /></ProtectedRoute>} />
      <Route path="/staff/incidents/:id" element={<ProtectedRoute staffOnly><IncidentDetailPage /></ProtectedRoute>} />

      <Route path="/admin/incidents" element={<AdminRoute><IncidentListPage /></AdminRoute>} />
      <Route path="/admin/incidents/new" element={<AdminRoute><IncidentReportPage /></AdminRoute>} />
      <Route path="/admin/incidents/:id" element={<AdminRoute><IncidentDetailPage /></AdminRoute>} />

      {/* Support Case Management & Dispute Resolution */}
      <Route path="/support-cases/:id" element={<ProtectedRoute staffOnly><SupportCaseDetailPage /></ProtectedRoute>} />
      <Route path="/staff/support-cases" element={<ProtectedRoute staffOnly><SupportCaseListPage /></ProtectedRoute>} />
      <Route path="/staff/support-cases/new" element={<ProtectedRoute staffOnly><SupportCaseCreatePage /></ProtectedRoute>} />
      <Route path="/staff/support-cases/:id" element={<ProtectedRoute staffOnly><SupportCaseDetailPage /></ProtectedRoute>} />

      <Route path="/admin/support-cases" element={<AdminRoute><SupportCaseListPage /></AdminRoute>} />
      <Route path="/admin/support-cases/new" element={<AdminRoute><SupportCaseCreatePage /></AdminRoute>} />
      <Route path="/admin/support-cases/:id" element={<AdminRoute><SupportCaseDetailPage /></AdminRoute>} />

      {/* revenue dashboard and  check-in report / staff (the organizer of the concert). */}
      <Route path="/organizer/events/:id/revenue" element={<ProtectedRoute organizerOnly><RevenueDashboardPage /></ProtectedRoute>} />
      <Route path="/organizer/events/:id/checkin" element={<ProtectedRoute organizerOnly><CheckinManagementPage /></ProtectedRoute>} />
      <Route path="/organizer/events/:id/staff" element={<ProtectedRoute organizerOnly><CheckinManagementPage /></ProtectedRoute>} />
      <Route path="/organizer/checkin" element={<ProtectedRoute organizerOnly><CheckinManagementPage /></ProtectedRoute>} />
      <Route path="/organizer/checkin-staff" element={<ProtectedRoute organizerOnly><CheckinManagementPage /></ProtectedRoute>} />
      <Route path="/organizer/staff" element={<ProtectedRoute organizerOnly><OrganizerStaffPage /></ProtectedRoute>} />

      {/* Organizer panel: organizer accounts only. */}
      <Route
        path="/organizer/dashboard"
        element={
          <ProtectedRoute organizerOnly>
            <OrganizerDashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/organizer/events"
        element={
          <ProtectedRoute organizerOnly>
            <MyConcertsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/organizer/events/new"
        element={
          <ProtectedRoute organizerOnly>
            <CreateEventWizard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/organizer/events/:id/edit"
        element={
          <ProtectedRoute organizerOnly>
            <CreateEventWizard />
          </ProtectedRoute>
        }
      />
      {[
        ["seating", "seating"], ["pricing", "pricing"], ["refunds", "refunds"],
      ].map(([path, section]) => <Route key={path} path={`/organizer/events/:id/${path}`} element={<ProtectedRoute organizerOnly><EventConfigurationPage section={section} /></ProtectedRoute>} />)}

      {/* Admin moderation queue - requires the Admin role. */}
      <Route
        path="/admin/events"
        element={
          <ProtectedRoute adminOnly>
            <AdminEventsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/events/all"
        element={
          <ProtectedRoute adminOnly>
            <AdminAllEventsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/events/:id"
        element={
          <ProtectedRoute adminOnly>
            <AdminEventDetailPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/tickets"
        element={
          <ProtectedRoute adminOnly>
            <AdminTicketsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/tickets/:ticketId"
        element={
          <ProtectedRoute adminOnly>
            <AdminTicketDetailPage />
          </ProtectedRoute>
        }
      />

      {/* User gui yeu cau tro thanh Organizer */}
      <Route
        path="/organizer/request"
        element={
          <ProtectedRoute>
            <RequestOrganizerPage />
          </ProtectedRoute>
        }
      />

      {/* Xac thuc danh tinh (eKYC) bang camera */}
      <Route
        path="/kyc"
        element={
          <ProtectedRoute>
            <KycPage />
          </ProtectedRoute>
        }
      />

      {/* Khu vuc Admin */}
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminDashboardPage />
          </AdminRoute>
        }
      />
      <Route path="/admin/queue" element={<AdminRoute><QueueManagementPage /></AdminRoute>} />
      <Route path="/admin/queue/abuse-alerts" element={<AdminRoute><QueueAbuseAlertsPage /></AdminRoute>} />
      <Route path="/admin/queue/abuse-alerts/:alertId" element={<AdminRoute><QueueAbuseAlertDetailPage /></AdminRoute>} />
      <Route
        path="/admin/users"
        element={
          <AdminRoute>
            <UserManagementPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/roles"
        element={
          <AdminRoute>
            <RoleManagementPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/organizer-requests"
        element={
          <AdminRoute>
            <OrganizerRequestsAdminPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/reviews"
        element={
          <AdminRoute>
            <ReviewManagementPage />
          </AdminRoute>
        }
      />
      {/* Notifications - Available for Customer & Organizer */}
      <Route path="/notifications" element={<ProtectedRoute><NotificationCenterPage /></ProtectedRoute>} />

      {/* Voucher Management - Organizer */}
      <Route path="/organizer/vouchers" element={<ProtectedRoute organizerOnly><VoucherManagementPage /></ProtectedRoute>} />

      <Route path="/admin/wishlists" element={<AdminRoute><WishlistManagementPage /></AdminRoute>} />
      <Route path="/admin/kyc/consent" element={<AdminRoute><KycConsentAdminPage /></AdminRoute>} />
      <Route path="/admin/kyc/deletion-requests" element={<AdminRoute><KycDeletionAdminPage /></AdminRoute>} />
      <Route path="/admin/kyc-images" element={<AdminRoute><KycImagesAdminPage /></AdminRoute>} />
      <Route path="/admin/kyc/settings" element={<AdminRoute><KycSettingsAdminPage /></AdminRoute>} />
      <Route path="/admin/kyc/access-logs" element={<AdminRoute><KycAccessLogAdminPage /></AdminRoute>} />
      <Route path="/admin/audit-logs" element={<AdminRoute><AuditLogAdminPage /></AdminRoute>} />
      <Route path="/admin/fraud-alerts" element={<AdminRoute><FraudAlertDashboardPage /></AdminRoute>} />
      <Route path="/admin/fraud-alerts/:id" element={<StaffRoute><FraudAlertDetailPage /></StaffRoute>} />
      <Route path="/admin/risk/decisions/:id" element={<StaffRoute><RiskDecisionDetailPage /></StaffRoute>} />
      <Route path="/admin/fraud-cases" element={<StaffRoute><FraudCaseListPage /></StaffRoute>} />
      <Route path="/admin/risk/policy" element={<AdminRoute><RiskPolicyPage /></AdminRoute>} />
      <Route path="/admin/risk/blocks" element={<AdminRoute><RiskBlocksPage /></AdminRoute>} />
      <Route path="/admin/risk/appeals" element={<AdminRoute><AppealAdminListPage /></AdminRoute>} />
      <Route path="/admin/risk/appeals/:id" element={<AdminRoute><AppealReviewPage /></AdminRoute>} />
      <Route path="/risk/decisions/:id/appeal" element={<ProtectedRoute><SubmitAppealPage /></ProtectedRoute>} />
      <Route path="/admin/seating-templates" element={<AdminRoute><AdminSeatingTemplatesPage /></AdminRoute>} />
      <Route path="/admin/vouchers" element={<AdminRoute><VoucherManagementPage /></AdminRoute>} />

      {/* Staff Check-in & Gate Assignment */}
      <Route path="/staff/gate-assignment" element={<ProtectedRoute staffOnly><ViewGateAssignmentPage /></ProtectedRoute>} />
      <Route path="/staff/gate-assignment/:eventId" element={<ProtectedRoute staffOnly><ViewGateAssignmentPage /></ProtectedRoute>} />
      <Route path="/staff/checkin/:eventId" element={<ProtectedRoute staffOnly><StaffCheckinTerminalPage /></ProtectedRoute>} />

      {/* Admin Ticket Governance, Policies & Verifications */}
      <Route path="/admin/ticket-governance" element={<AdminRoute><TicketGovernancePage /></AdminRoute>} />
      <Route path="/admin/policies" element={<AdminRoute><SystemPoliciesPage /></AdminRoute>} />

      {/* Organizer Verification & Real-time Check-in Monitor (UC_11.3, 14.1, 14.7) */}
      <Route path="/organizer/events/:eventId/realtime-checkin" element={<ProtectedRoute organizerOnly><RealtimeCheckinMonitorPage /></ProtectedRoute>} />
      <Route path="/organizer/realtime-checkin" element={<ProtectedRoute organizerOnly><RealtimeCheckinMonitorPage /></ProtectedRoute>} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/403" element={<UnauthorizedPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}


