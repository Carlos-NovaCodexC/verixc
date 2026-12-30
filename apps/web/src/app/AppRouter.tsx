import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { ChangePasswordScreen } from "../features/auth/screens/ChangePasswordScreen";
import { EnrollTotpScreen } from "../features/auth/screens/EnrollTotpScreen";
import { VerifyTotpScreen } from "../features/auth/screens/VerifyTotpScreen";
import { RequireRole } from "../features/users/RequireRole";
import { UsersScreen } from "../features/users/UsersScreen";
import { SupportChannelsScreen } from "../features/support/SupportChannelsScreen";
import { CampaignsListScreen } from "../features/campaigns/CampaignsListScreen";
import { CampaignFormScreen } from "../features/campaigns/CampaignFormScreen";
import { CampaignDetailScreen } from "../features/campaigns/CampaignDetailScreen";
import { EventFormScreen } from "../features/campaigns/EventFormScreen";
import { OrdersListScreen } from "../features/campaigns/OrdersListScreen";
import { PaymentsReviewScreen } from "../features/campaigns/PaymentsReviewScreen";
import { PublicCatalogScreen } from "../features/public/PublicCatalogScreen";
import { PublicCampaignScreen } from "../features/public/PublicCampaignScreen";
import { PublicEventScreen } from "../features/public/PublicEventScreen";
import { EventAuditScreen } from "../features/public/EventAuditScreen";
import { OrderConfirmationScreen } from "../features/public/OrderConfirmationScreen";
import { RulesScreen } from "../features/public/RulesScreen";
import { ConsultOrdersScreen } from "../features/public/ConsultOrdersScreen";
import { MyOrdersScreen } from "../features/public/MyOrdersScreen";
import { AuditLogScreen } from "../features/audit/AuditLogScreen";
import { AnalyticsScreen } from "../features/analytics/AnalyticsScreen";
import { Gate } from "./Gate";
import { RootScreen } from "./RootScreen";

function AuthenticatedRoutes() {
  return (
    <Gate>
      <Routes>
        <Route path="/login" element={<LoginScreen />} />
        <Route path="/change-password" element={<ChangePasswordScreen />} />
        <Route path="/2fa/enroll" element={<EnrollTotpScreen />} />
        <Route path="/2fa/verify" element={<VerifyTotpScreen />} />
        <Route path="/admin" element={<AnalyticsScreen />} />
        <Route
          path="/users"
          element={
            <RequireRole role="SUPER_ADMIN">
              <UsersScreen />
            </RequireRole>
          }
        />
        <Route
          path="/auditoria-interna"
          element={
            <RequireRole role="SUPER_ADMIN">
              <AuditLogScreen />
            </RequireRole>
          }
        />
        <Route
          path="/support-channels"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SupportChannelsScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns"
          element={
            <RequireRole role="SUPER_ADMIN">
              <CampaignsListScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/new"
          element={
            <RequireRole role="SUPER_ADMIN">
              <CampaignFormScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/:id"
          element={
            <RequireRole role="SUPER_ADMIN">
              <CampaignDetailScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/:id/edit"
          element={
            <RequireRole role="SUPER_ADMIN">
              <CampaignFormScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/:campaignId/events/new"
          element={
            <RequireRole role="SUPER_ADMIN">
              <EventFormScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/:campaignId/events/:eventId/edit"
          element={
            <RequireRole role="SUPER_ADMIN">
              <EventFormScreen />
            </RequireRole>
          }
        />
        <Route
          path="/campaigns/:campaignId/events/:eventId/orders"
          element={
            <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
              <OrdersListScreen />
            </RequireRole>
          }
        />
        <Route
          path="/pagos/revision"
          element={
            <RequireRole role={["SUPER_ADMIN", "OPERATOR"]}>
              <PaymentsReviewScreen />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Gate>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootScreen />} />
        <Route path="/participar" element={<PublicCatalogScreen />} />
        <Route path="/participar/:campaignId" element={<PublicCampaignScreen />} />
        <Route path="/participar/:campaignId/:eventId" element={<PublicEventScreen />} />
        <Route path="/participar/:campaignId/:eventId/auditoria" element={<EventAuditScreen />} />
        <Route path="/reglas" element={<RulesScreen />} />
        <Route path="/consultar" element={<ConsultOrdersScreen />} />
        <Route path="/mis-ordenes" element={<MyOrdersScreen />} />
        <Route path="/ordenes/:accessToken" element={<OrderConfirmationScreen />} />
        <Route path="/*" element={<AuthenticatedRoutes />} />
      </Routes>
    </BrowserRouter>
  );
}
