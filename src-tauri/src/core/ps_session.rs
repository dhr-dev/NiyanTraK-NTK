use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

pub struct PsSession {
    child: Child,
    stdout_reader: BufReader<std::process::ChildStdout>,
    // Keep the drain thread alive for the lifetime of the session. Dropping a
    // JoinHandle detaches it; the pipe closes when the child process exits.
    _stderr_drain: std::thread::JoinHandle<()>,
}

impl PsSession {
    fn new() -> std::io::Result<Self> {
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NoExit", "-Command", "-"]);
        cmd.stdin(Stdio::piped());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        #[cfg(windows)]
        cmd.creation_flags(0x08004000); // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS

        let mut child = cmd.spawn()?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| std::io::Error::other("Failed to capture stdout"))?;
        let mut stderr = child
            .stderr
            .take()
            .ok_or_else(|| std::io::Error::other("Failed to capture stderr"))?;

        // A piped stderr stream must be consumed continuously. Otherwise a
        // verbose PowerShell/native command can fill the OS pipe and block the
        // child before it writes the stdout completion marker.
        let stderr_drain = std::thread::spawn(move || {
            let mut sink = std::io::sink();
            let _ = std::io::copy(&mut stderr, &mut sink);
        });

        Ok(Self {
            child,
            stdout_reader: BufReader::new(stdout),
            _stderr_drain: stderr_drain,
        })
    }

    fn send_command(&mut self, command: &str) -> std::io::Result<String> {
        let stdin = self
            .child
            .stdin
            .as_mut()
            .ok_or_else(|| std::io::Error::other("Failed to capture stdin"))?;

        // Redirect PowerShell output streams and append a marker so the persistent
        // session can distinguish this command's output from the next command.
        writeln!(
            stdin,
            "{} 6>&1 2>&1; Write-Output \"__PS_CMD_DONE__\"",
            command
        )?;
        stdin.flush()?;

        let mut output = String::new();
        let mut line = String::new();

        loop {
            line.clear();
            let bytes_read = self.stdout_reader.read_line(&mut line)?;
            if bytes_read == 0 {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    "PowerShell stdout EOF reached (process died)",
                ));
            }

            if line.trim() == "__PS_CMD_DONE__" {
                break;
            }

            output.push_str(&line);
        }

        Ok(output)
    }
}

// PowerShell single-quoted literals treat all content as data. Embedded single
// quotes are represented by doubling them, preventing values from becoming code.
fn quote_powershell_literal(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

fn build_script_invocation(script_path: &Path, args: &[&str]) -> String {
    let quoted_path = quote_powershell_literal(&script_path.to_string_lossy());
    let quoted_args = args
        .iter()
        .map(|arg| quote_powershell_literal(arg))
        .collect::<Vec<_>>()
        .join(", ");

    format!(
        "$scriptPath = {}; $scriptArguments = @({}); & $scriptPath @scriptArguments",
        quoted_path, quoted_args
    )
}

// Global thread-safe instance
static SESSION: OnceLock<Mutex<Option<PsSession>>> = OnceLock::new();

fn get_session() -> &'static Mutex<Option<PsSession>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

/// Run a PowerShell script with separately supplied arguments.
///
/// Paths and arguments are encoded as PowerShell string literals rather than
/// interpolated as executable command fragments.
pub fn run_script(script_path: &Path, args: &[&str]) -> std::io::Result<String> {
    let invocation = build_script_invocation(script_path, args);
    let mut lock = get_session().lock().unwrap();

    if lock.is_none() {
        *lock = Some(PsSession::new()?);
        println!("[PsSession] Persistent PowerShell session started.");
    }

    if let Some(ref mut session) = *lock {
        match session.send_command(&invocation) {
            Ok(output) => Ok(output),
            Err(error) => {
                println!(
                    "[PsSession] Command failed ({:?}), restarting session...",
                    error
                );
                *lock = None;
                match PsSession::new() {
                    Ok(mut new_session) => {
                        let result = new_session.send_command(&invocation);
                        *lock = Some(new_session);
                        result
                    }
                    Err(restart_error) => Err(restart_error),
                }
            }
        }
    } else {
        Err(std::io::Error::other(
            "Failed to initialize PowerShell session",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::{build_script_invocation, quote_powershell_literal};
    use std::path::Path;

    #[test]
    fn quotes_single_quotes_as_data() {
        assert_eq!(quote_powershell_literal("O'Brien"), "'O''Brien'");
    }

    #[test]
    fn builds_invocation_with_separate_script_arguments() {
        let invocation = build_script_invocation(
            Path::new("C:\\Program Files\\O'Brien\\OmenHwCtl.ps1"),
            &["-SetFanLevel", "30"],
        );

        assert_eq!(
            invocation,
            "$scriptPath = 'C:\\Program Files\\O''Brien\\OmenHwCtl.ps1'; $scriptArguments = @('-SetFanLevel', '30'); & $scriptPath @scriptArguments"
        );
    }

    #[test]
    fn command_like_argument_content_remains_inside_a_literal() {
        let invocation = build_script_invocation(
            Path::new("OmenHwCtl.ps1"),
            &["-SetFanLevel", "30'; Write-Output hacked; '"],
        );

        assert!(invocation.contains("'30''; Write-Output hacked; '''"));
        assert!(!invocation.contains("30'; Write-Output hacked; '"));
    }

    #[test]
    fn supports_scripts_without_arguments() {
        assert_eq!(
            build_script_invocation(Path::new("script.ps1"), &[]),
            "$scriptPath = 'script.ps1'; $scriptArguments = @(); & $scriptPath @scriptArguments"
        );
    }
}
