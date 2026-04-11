# Node.js Application Dockerfile
FROM node:18-slim

# Create app directory
WORKDIR /usr/src/app

# Install app dependencies
# A wildcard is used to ensure both package.json AND package-lock.json are copied
COPY package*.json ./

# Install only production dependencies
RUN npm install --omit=dev

# Bundle app source
COPY . .

# Expose ports: 3000 (HTTP), 3001 (WebSockets)
EXPOSE 3000
EXPOSE 3001

# Command to run the application
CMD [ "node", "server.js" ]
