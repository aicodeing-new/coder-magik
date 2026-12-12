#!/bin/sh
set -eu

gpu_count=$4
imex_channel0=$5
if [ "$gpu_count" = 0 ]; then
	sh -c "$1"
else
	sh -c "$1" bootstrap-tools prlimit:util-linux setpriv:util-linux
fi
sh -c "$2"

if [ "$gpu_count" = 0 ]; then
	exec runuser -u coder -- env HOME=/home/coder USER=coder LOGNAME=coder sh -c "$3"
fi

if [ "$imex_channel0" = true ]; then
	channels=/dev/nvidia-caps-imex-channels
	# Preserve channels and permissions supplied by the container runtime.
	if [ ! -e "$channels" ]; then
		major=$(awk '$2 == "nvidia-caps-imex-channels" { print $1; exit }' /proc/devices)
		if [ -n "$major" ]; then
			# The workspace has all physical GPUs on this node and a private /dev.
			mkdir -m 0755 "$channels"
			mknod -m 0600 "$channels/channel0" c "$major" 0
			chown coder "$channels/channel0"
		fi
	fi
	if [ ! -c "$channels/channel0" ]; then
		echo "NVIDIA IMEX channel0 is unavailable. Check the node driver and assigned channels." >&2
	fi
fi

# Raise both limits before switching UID. Ambient IPC_LOCK reaches agent children.
exec prlimit --memlock=unlimited:unlimited -- \
	setpriv --reuid=coder --regid="$(id -g coder)" --init-groups \
	--inh-caps=-all,+ipc_lock --ambient-caps=-all,+ipc_lock -- \
	env HOME=/home/coder USER=coder LOGNAME=coder SHELL=/bin/bash sh -c "$3"
