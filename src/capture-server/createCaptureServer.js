import { createServer } from "node:http";

export function createCaptureServer() {
  const captures = [];

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");

    // GET: Read captured actions for a particular event
    if (req.method === "GET" && url.pathname === "/captures") {
      const eventId = url.searchParams.get("eventId");

      if (!eventId) {
        res.writeHead(400, {
          "Content-Type": "application/json",
        });

        res.end(
          JSON.stringify({
            error: "eventId is required",
          }),
        );
        return;
      }

      const matchingCaptures = captures.filter(
        (capture) => capture.eventId === eventId,
      );

      res.writeHead(200, {
        "Content-Type": "application/json",
      });

      res.end(
        JSON.stringify({
          eventId,
          count: matchingCaptures.length,
          captures: matchingCaptures,
        }),
      );

      return;
    }

    // DELETE: Clear captures for one specific event
    if (req.method === "DELETE" && url.pathname === "/captures") {
      const eventId = url.searchParams.get("eventId");

      if (!eventId) {
        res.writeHead(400, {
          "Content-Type": "application/json",
        });

        res.end(
          JSON.stringify({
            error: "eventId is required",
          }),
        );
        return;
      }

      const beforeCount = captures.length;

      // Remove matching captures without affecting other events
      for (let i = captures.length - 1; i >= 0; i--) {
        if (captures[i].eventId === eventId) {
          captures.splice(i, 1);
        }
      }

      res.writeHead(200, {
        "Content-Type": "application/json",
      });

      res.end(
        JSON.stringify({
          eventId,
          removed: beforeCount - captures.length,
        }),
      );

      return;
    }

    // POST: Record a simulated email or API action
    if (req.method === "POST" && url.pathname === "/capture") {
      try {
        const MAX_BODY_SIZE = 64 * 1024; // 64 KB
        const chunks = [];

        let bodySize = 0;
        let tooLarge = false;

        // Read the request while limiting stored data
        for await (const chunk of req) {
          bodySize += chunk.length;

          if (bodySize > MAX_BODY_SIZE) {
            tooLarge = true;
            continue;
          }

          chunks.push(chunk);
        }

        // Reject oversized requests
        if (tooLarge) {
          res.writeHead(413, {
            "Content-Type": "application/json",
          });

          res.end(
            JSON.stringify({
              error: "Capture payload too large",
            }),
          );

          return;
        }

        // Parse the received JSON
        const body = Buffer.concat(chunks).toString("utf8");
        const payload = JSON.parse(body);

        // Validate the capture payload
        if (
          !payload ||
          typeof payload !== "object" ||
          Array.isArray(payload) ||
          typeof payload.eventId !== "string" ||
          payload.eventId.trim().length === 0 ||
          !["email", "api"].includes(payload.kind) ||
          (payload.details !== undefined &&
            (payload.details === null ||
              typeof payload.details !== "object" ||
              Array.isArray(payload.details)))
        ) {
          res.writeHead(400);
          res.end("Invalid capture payload");
          return;
        }

        // Store the captured action in memory
        captures.push({
          eventId: payload.eventId,
          kind: payload.kind,
          details: payload.details ?? {},
          receivedAt: new Date().toISOString(),
        });

        res.writeHead(202, {
          "Content-Type": "application/json",
        });

        res.end(
          JSON.stringify({
            captured: true,
          }),
        );
      } catch (error) {
        res.writeHead(400);
        res.end("Invalid JSON");
      }

      return;
    }

    // Unknown routes
    res.writeHead(404);
    res.end("Not Found");
  });

  return {
    server,

    getCaptures(eventId) {
      return captures.filter((capture) => capture.eventId === eventId);
    },

    clearCaptures() {
      captures.length = 0;
    },
  };
}
