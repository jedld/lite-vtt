#!/bin/bash
# Kill processes using ports 5173 (Vite dev) and 4000 (Express server)

PORTS="5173 4000"

for PORT in $PORTS; do
    PIDS=$(lsof -ti :$PORT 2>/dev/null)
    if [ -n "$PIDS" ]; then
        echo "Killing processes on port $PORT: $PIDS"
        echo "$PIDS" | xargs kill -9 2>/dev/null
    else
        echo "No process found on port $PORT"
    fi
done

echo "Done."
