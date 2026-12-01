import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { API } from "#/api/api";
import { MockUserMember, MockWorkspace } from "#/testHelpers/entities";
import {
	renderWithWorkspaceSettingsLayout,
	waitForLoaderToBeRemoved,
} from "#/testHelpers/renderHelpers";
import WorkspaceSettingsPage from "./WorkspaceSettingsPage";

test("does not load workspace settings for a platform-managed user opening a direct link", async () => {
	vi.spyOn(API, "getAuthenticatedUser").mockResolvedValueOnce({
		...MockUserMember,
		workspace_management_restricted: true,
	});
	const load = vi.spyOn(API, "getWorkspaceByOwnerAndName");
	renderWithWorkspaceSettingsLayout(<WorkspaceSettingsPage />, {
		route: "/@test-user/test-workspace/settings",
		path: "/:username/:workspace/settings",
	});
	await screen.findByRole("dialog", { name: /permission/i });
	expect(load).not.toHaveBeenCalled();
});

test("Submit the workspace settings page successfully", async () => {
	// Mock the API calls that loads data
	vi.spyOn(API, "getWorkspaceByOwnerAndName").mockResolvedValueOnce({
		...MockWorkspace,
	});
	// Mock the API calls that submit data
	const patchWorkspaceSpy = vi.spyOn(API, "patchWorkspace").mockResolvedValue();
	// Setup event and rendering
	const user = userEvent.setup();
	renderWithWorkspaceSettingsLayout(<WorkspaceSettingsPage />, {
		route: "/@test-user/test-workspace/settings",
		path: "/:username/:workspace/settings",
		// Need this because after submit the user is redirected
		extraRoutes: [{ path: "/:username/:workspace", element: <div /> }],
	});
	await waitForLoaderToBeRemoved();
	// Fill the form and submit
	const form = screen.getByTestId("form");
	const name = within(form).getByLabelText("Name");
	await user.clear(name);
	await user.type(within(form).getByLabelText("Name"), "new-name");
	await user.click(within(form).getByRole("button", { name: /save/i }));
	// Assert that the API calls were made with the correct data
	await waitFor(() => {
		expect(patchWorkspaceSpy).toHaveBeenCalledWith(MockWorkspace.id, {
			name: "new-name",
		});
	});
});

test("Copies the workspace UUID to the clipboard", async () => {
	// Mock the API calls that loads data
	vi.spyOn(API, "getWorkspaceByOwnerAndName").mockResolvedValueOnce({
		...MockWorkspace,
	});
	const writeText = vi
		.spyOn(navigator.clipboard, "writeText")
		.mockResolvedValue(undefined);
	const user = userEvent.setup();
	renderWithWorkspaceSettingsLayout(<WorkspaceSettingsPage />, {
		route: "/@test-user/test-workspace/settings",
		path: "/:username/:workspace/settings",
	});
	await waitForLoaderToBeRemoved();
	const form = screen.getByTestId("form");
	await user.click(within(form).getByText(MockWorkspace.id));
	expect(writeText).toHaveBeenCalledWith(MockWorkspace.id);
});

test("Name field is disabled if renames are disabled", async () => {
	// Mock the API calls that loads data
	vi.spyOn(API, "getWorkspaceByOwnerAndName").mockResolvedValueOnce({
		...MockWorkspace,
		allow_renames: false,
	});
	renderWithWorkspaceSettingsLayout(<WorkspaceSettingsPage />, {
		route: "/@test-user/test-workspace/settings",
		path: "/:username/:workspace/settings",
		// Need this because after submit the user is redirected
		extraRoutes: [{ path: "/:username/:workspace", element: <div /> }],
	});
	await waitForLoaderToBeRemoved();
	// Fill the form and submit
	const form = screen.getByTestId("form");
	const name = within(form).getByLabelText("Name");
	expect(name).toBeDisabled();
});
