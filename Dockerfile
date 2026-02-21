# Use a lightweight Node.js base image
FROM node:18-bullseye-slim

# Install ffmpeg via apt-get (required for node-rtsp-stream and background recording)
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*

# Set working directory inside the container
WORKDIR /usr/src/app

# Copy package.json and package-lock.json first to leverage Docker layer caching
COPY package*.json ./

# Install Node dependencies
RUN npm install --production

# Copy the rest of the application code
COPY . .

# Ensure the recordings directory exists
RUN mkdir -p /usr/src/app/recordings

# Expose the standard web server port
EXPOSE 3000

# Expose a block of ports for the dynamic WebSocket cameras (e.g. up to 21 cameras)
EXPOSE 9999-10020

# Command to start the proxy server
CMD [ "node", "server.js" ]
