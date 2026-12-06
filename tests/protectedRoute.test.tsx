// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ProtectedRoute from "../src/components/ProtectedRoute";

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({ loading: false, isAuthenticated: false, isAdmin: false, dbError: "Request failed (404)." }),
}));
afterEach(cleanup);

describe("unavailable API", () => {
  it("does not misdiagnose a session routing failure as a missing database connection", () => {
    render(<MemoryRouter><ProtectedRoute><p>Private content</p></ProtectedRoute></MemoryRouter>);
    expect(screen.getByRole("heading").textContent).toBe("The service isn't reachable");
    expect(screen.getByRole("alert").textContent).toContain("Request failed (404).");
    expect(screen.getByRole("alert").textContent).toContain("API deployment, routing, and database connection");
    expect(screen.queryByText("Private content")).toBeNull();
    expect(screen.getByRole("alert").textContent).not.toContain("connect the Neon database");
  });
});
