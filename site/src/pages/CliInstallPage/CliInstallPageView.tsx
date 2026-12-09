import { cn } from "cn";
import { Link as RouterLink } from "react-router";
import { CodeExample } from "#/components/CodeExample/CodeExample";
import { Welcome } from "#/components/Welcome/Welcome";

type CliInstallPageViewProps = {
	origin: string;
};

export const CliInstallPageView: React.FC<CliInstallPageViewProps> = ({
	origin,
}) => {
	const windowsBinary = `${origin}/bin/coder-windows-amd64.exe`;
	const methods = [
		{
			title: "PowerShell (Windows x64)",
			copyLabel: "Copy PowerShell command",
			code: `Invoke-WebRequest -UseBasicParsing -Uri "${windowsBinary}" -OutFile coder.exe`,
		},
		{
			title: "CMD (Windows x64)",
			copyLabel: "Copy CMD command",
			code: `curl.exe -fL "${windowsBinary}" -o coder.exe`,
		},
		{
			title: "Bash (Linux, macOS, WSL)",
			copyLabel: "Copy Bash command",
			code: `curl -fsSL "${origin}/install.sh" | sh`,
		},
	];
	return (
		<div
			className={cn(
				"mx-auto min-h-screen w-[640px] max-w-full px-4 py-6",
				"flex flex-1 flex-col items-center justify-center",
			)}
		>
			<Welcome>Install the Coder&nbsp;CLI</Welcome>

			<div className="mt-4 grid w-full gap-4">
				{methods.map(({ title, code, copyLabel }) => (
					<section key={title}>
						<h2 className="mb-1 text-base font-semibold">{title}</h2>
						<CodeExample code={code} copyLabel={copyLabel} secret={false} />
					</section>
				))}
			</div>
			<p className="mt-4 w-full text-sm text-content-secondary">
				Verify in the Windows download folder with{" "}
				<code>.\coder.exe version</code>. In Bash, run{" "}
				<code>coder version</code>.
			</p>

			<div className="pt-4">
				<RouterLink
					to="/workspaces"
					className="block py-4 text-center text-content-primary underline decoration-[hsla(0,0%,100%,0.7)] underline-offset-[3px] hover:no-underline"
				>
					Go to workspaces
				</RouterLink>
			</div>
			<div className="mt-6 text-xs text-content-secondary">
				&copy; {new Date().getFullYear()} Coder Technologies, Inc.
			</div>
		</div>
	);
};
