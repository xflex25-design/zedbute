import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  MetadataValidationBanner,
  formatFriendlyValidationMessage,
} from "@/components/once/MetadataValidationBanner";
import type { ValidationReport } from "../../server/once/types";

describe("Unit Tests: Friendly MetadataValidationBanner", () => {
  it("hides technical schema field keys and internal ONCE/OpenAPI text while keeping Fix jump working", () => {
    const onJumpToField = vi.fn();
    const report: ValidationReport = {
      valid: false,
      submittable: false,
      rulesSource: "live",
      schemaSource: "live",
      missingFields: [
        "release.primary_artist_name",
        "release.title",
        "release.cline_owner",
        "release.pline_owner",
        "release.contributors",
      ],
      errors: [
        {
          field: "release.primary_artist_name",
          code: "required_field",
          message: "Enter your primary artist or band name.",
          severity: "error",
        },
        {
          field: "release.title",
          code: "required_field",
          message: "Enter your release title.",
          severity: "error",
        },
        {
          field: "release.cline_owner",
          code: "required_field",
          message: "Enter the C-line copyright owner (usually your legal name or label).",
          severity: "error",
        },
        {
          field: "release.pline_owner",
          code: "required_field",
          message: "Enter the P-line master recording owner (usually your legal name or label).",
          severity: "error",
        },
        {
          field: "release.contributors",
          code: "missing_producer",
          message: "Add a Producer credit for this release.",
          severity: "error",
        },
      ],
      warnings: [],
    };

    render(<MetadataValidationBanner report={report} onJumpToField={onJumpToField} />);

    // Friendly messages are displayed
    expect(screen.getByText("Enter your primary artist or band name.")).toBeInTheDocument();
    expect(screen.getByText("Enter your release title.")).toBeInTheDocument();
    expect(
      screen.getByText("Enter the C-line copyright owner (usually your legal name or label).")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enter the P-line master recording owner (usually your legal name or label).")
    ).toBeInTheDocument();
    expect(screen.getByText("Add a Producer credit for this release.")).toBeInTheDocument();

    // Technical schema keys and internal ONCE/OpenAPI labels are NOT rendered
    expect(screen.queryByText("release.primary_artist_name")).not.toBeInTheDocument();
    expect(screen.queryByText("release.title")).not.toBeInTheDocument();
    expect(screen.queryByText("release.cline_owner")).not.toBeInTheDocument();
    expect(screen.queryByText("release.pline_owner")).not.toBeInTheDocument();
    expect(screen.queryByText("release.contributors")).not.toBeInTheDocument();
    expect(screen.queryByText(/Live ONCE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/OpenAPI/i)).not.toBeInTheDocument();

    // Clicking "Fix" still navigates using the internal field key
    const fixButtons = screen.getAllByRole("button", { name: "Fix" });
    expect(fixButtons).toHaveLength(5);
    fireEvent.click(fixButtons[0]);
    expect(onJumpToField).toHaveBeenCalledWith("release.primary_artist_name");
  });

  it("sanitizes any accidental raw dot-notation keys or ONCE mentions inside messages", () => {
    expect(formatFriendlyValidationMessage("release.primary_artist_name is required")).toBe(
      "Primary Artist is required"
    );
    expect(formatFriendlyValidationMessage("ONCE assigns a barcode automatically.")).toBe(
      "ZedBute assigns a barcode automatically."
    );
  });
});
