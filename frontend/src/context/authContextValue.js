import { createContext, useContext } from "react";

// Kept apart from AuthProvider so the provider module only exports a component
// (React Fast Refresh requirement). Consumers import useAuth from here and
// AuthProvider from "./AuthContext".
export const AuthContext = createContext(null);

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
