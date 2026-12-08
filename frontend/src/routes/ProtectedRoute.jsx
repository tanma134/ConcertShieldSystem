import { Navigate } from "react-router-dom";
import { useAuth } from "../context/authContextValue";

// Each panel is scoped to exactly one role, and a role never inherits another panel:
//   /admin/*      -> Admin only
//   /organizer/*  -> Organizer only
//   /staff/*      -> Staff only
//   customer area -> Customer and Organizer (an organizer account is also a buyer)
// Admin and Staff are therefore kept out of the customer area and out of each other's
// panels. Account-level pages (/profile, /notifications) stay open to every signed-in
// user, because they are not a panel.
export default function ProtectedRoute({
  children,
  adminOnly = false,
  organizerOnly = false,
  staffOnly = false,
  customerOnly = false,
}) {
  const { isAuthenticated, authReady, isAdmin, isOrganizer, isStaff } = useAuth();

  if (!authReady) {
    return null;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/unauthorized" replace />;
  }

  // Organizer panel: organizer accounts only. Admins are not organizers.
  if (organizerOnly && !isOrganizer) {
    return isAdmin ? <Navigate to="/unauthorized" replace /> : <Navigate to="/organizer/request" replace />;
  }

  // Staff portal: staff accounts only. Admins and organizers are not staff.
  if (staffOnly && !isStaff) {
    return <Navigate to="/unauthorized" replace />;
  }

  // Customer area: a buyer is a customer or an organizer account. Admins and staff
  // work in their own panels and never shop through the customer area.
  if (customerOnly && (isAdmin || isStaff)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
}
