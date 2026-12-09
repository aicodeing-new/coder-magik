import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { TooltipProvider } from "#/components/Tooltip/Tooltip";
import { CliInstallPageView } from "./CliInstallPageView";

it.each([
	[
		"PowerShell",
		'Invoke-WebRequest -UseBasicParsing -Uri "https://dev.example.org/bin/coder-windows-amd64.exe" -OutFile coder.exe',
	],
	[
		"CMD",
		'curl.exe -fL "https://dev.example.org/bin/coder-windows-amd64.exe" -o coder.exe',
	],
	["Bash", 'curl -fsSL "https://dev.example.org/install.sh" | sh'],
])(
	"copies the %s install command for this deployment",
	async (shell, command) => {
		const user = userEvent.setup();
		const write = vi
			.spyOn(navigator.clipboard, "writeText")
			.mockResolvedValue(undefined);
		render(
			<MemoryRouter>
				<TooltipProvider>
					<CliInstallPageView origin="https://dev.example.org" />
				</TooltipProvider>
			</MemoryRouter>,
		);
		await user.click(
			screen.getByRole("button", { name: `Copy ${shell} command` }),
		);
		expect(write).toHaveBeenCalledWith(command);
	},
);
