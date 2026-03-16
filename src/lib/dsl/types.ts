// BPMN-like Diagram Types

export type NodeType = 
  | 'start'      // Start event (circle)
  | 'end'        // End event (thick circle)
  | 'task'       // Task/activity (rounded rectangle)
  | 'gateway'    // Gateway (diamond)
  | 'subprocess' // Subprocess with nested flow
  | 'event'      // Intermediate event
  | 'data'       // Data object
  | 'annotation'; // Text annotation

export interface DiagramNode {
  id: string;
  type: NodeType;
  label: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: DiagramFlow; // For subroutines
  depth: number; // Nesting level for visual depth
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  condition?: string; // For gateway branches
}

export interface DiagramFlow {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface Diagram {
  title?: string;
  flow: DiagramFlow;
}

// Layout types
export interface LayoutNode extends DiagramNode {
  x: number;
  y: number;
  width: number;
  height: number;
  children?: LayoutFlow;
}

export interface LayoutFlow {
  nodes: LayoutNode[];
  edges: DiagramEdge[];
  bounds: {
    width: number;
    height: number;
  };
}

// DSL Syntax:
// Lines define nodes and connections
// 
// Node syntax: type:id "label"
//   - start:start1 "Begin"
//   - task:process "Process Data"
//   - end:end1 "Finish"
//   - gateway:check "Is Valid?"
//   - sub:subprocess "Nested Process" { ...nested flow... }
//
// Connection syntax: from -> to
//   - start1 -> process
//   - process -> check
//   - check -> end1 [label: "yes"]
//
// Indentation or braces for subroutines

export const DEFAULT_DIAGRAM = `// Order Processing Workflow
// Demonstrates all BPMN node types

start:orderReceived "Order Received"
task:validate "Validate Order"
gateway:inStock "In Stock?"
task:reserve "Reserve Inventory"
task:notifyBackorder "Notify Backorder"
gateway:paymentOK "Payment OK?"
task:processPayment "Process Payment"
task:contactCustomer "Contact Customer"
task:prepareShipment "Prepare Shipment"
sub:shipping "Shipping & Delivery" {
  start:shipStart "Start Shipping"
  task:package "Package Items"
  task:label "Generate Label"
  gateway:shipMethod "Shipping Method"
  task:standardShip "Standard Shipping"
  task:expressShip "Express Shipping"
  task:handoff "Hand to Carrier"
  task:notifyCustomer "Send Tracking"
  end:shipDone "Shipped"
  
  shipStart -> package -> label -> shipMethod
  shipMethod -> standardShip -> handoff
  shipMethod -> expressShip -> handoff
  handoff -> notifyCustomer -> shipDone
}
end:orderComplete "Order Complete"
end:orderCancelled "Order Cancelled"

// Main flow connections
orderReceived -> validate -> inStock

// Stock decision paths
inStock -> reserve [label: "Yes"]
inStock -> notifyBackorder [label: "No"]

// Backorder leads to cancellation
notifyBackorder -> orderCancelled

// Reservation leads to payment
reserve -> paymentOK

// Payment decision paths
paymentOK -> processPayment [label: "Yes"]
paymentOK -> contactCustomer [label: "No"]

// Contact customer leads back to payment
contactCustomer -> processPayment

// Payment processing continues
processPayment -> prepareShipment -> shipping

// Shipping completion
shipping -> orderComplete
`;
